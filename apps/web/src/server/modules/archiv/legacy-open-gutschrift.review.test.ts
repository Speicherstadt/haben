import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today as heute } from "../../today.ts";

/*
 * Review #2307: Gutschrift an einen Kunden als Korrektur einer übernommenen Rechnung, danach Storno oder Verrechnung in
 * Haben. Daten erfunden.
 *
 * Was das Altprogramm schon gemeldet hat, nimmt Haben wie im Abgleich an (legacyVatByMonth): Vorsteuer und ihre Minderung
 * nach dem Belegdatum (§ 17 Abs. 1 Satz 2 und 8 UStG), Umsatzsteuer bei Ist mit der Zahlung (§ 13 Abs. 1 Nr. 1 Buchst. b
 * UStG). Eine Gutschrift vom Lieferanten und eine im Gutschriftverfahren (§ 14 Abs. 2 Satz 5 UStG) stehen deshalb ohne Steuer
 * in Haben; die Erstattung bzw. Zahlung zählt nur in der EÜR, im Jahr des Geldflusses (§ 11 EStG). Das Gutschriftverfahren
 * prüft sevdesk-offene-posten-arten.test.ts, mit Abruf über die API.
 */

const PDF = new TextEncoder().encode("%PDF-1.4\n% Gutschrift aus dem Altprogramm\n%%EOF\n");

function dkbCsv(rows: string[][]) {
  const header = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n`;
  const columns = `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
  return new TextEncoder().encode(`${header + columns + rows.map((r) => r.map((c) => `"${c}"`).join(";")).join("\n")}\n`);
}

const K = {
  SKR03: { verbindlichkeit: "1600", forderung: "1400", nichtFaellig: "1766" },
  SKR04: { verbindlichkeit: "3300", forderung: "1200", nichtFaellig: "3816" },
} as const;

describe.skipIf(!testDatabaseUrl)("Übernommene Kundengutschrift: Storno und Verrechnung (Postgres)", { timeout: 30_000 }, () => {
  let sql: postgres.Sql;
  let legacy: typeof import("./legacy-open.ts");
  let bank: typeof import("../bank/index.ts");
  let figures: typeof import("../umsatzsteuer/vat-figures.ts");
  let reports: typeof import("../auswertungen/reports.ts");
  let storage: typeof import("../../storage.ts");
  const actor = "test-user";
  const year = Number(heute().slice(0, 4));
  const alt = year - 1;

  beforeAll(async () => {
    sql = await setupTestDb();
    legacy = await import("./legacy-open.ts");
    bank = await import("../bank/index.ts");
    figures = await import("../umsatzsteuer/vat-figures.ts");
    reports = await import("../auswertungen/reports.ts");
    storage = await import("../../storage.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function setup(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(
      sql,
    )`truncate invoice_settlements, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries, document_amounts, documents,
      invoice_lines, invoices, lexoffice_voucher_files, lexoffice_vouchers, lexoffice_imports, contact_versions, contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen})`;
    await sql`insert into lexoffice_imports (status, progress) values ('fertig', ${JSON.stringify({ phase: "fertig" })}::jsonb)`;
  }

  /** Am 31.12. offene Gutschrift mit PDF; Beträge negativ wie gespeichert, im Januar ausgeglichen */
  async function gutschrift(values: {
    type: string;
    direction: "einnahme" | "ausgabe";
    number: string;
    net: number;
    tax: number;
    rate?: number;
    category?: string;
    /** Zeilen je Satz, sonst eine aus Netto und Steuer */
    taxes?: { rate: number; net: number; tax: number }[];
    /** Kennung in Lexoffice und gespeicherte Antwort, etwa mit `relatedVouchers` */
    lexofficeId?: string;
    raw?: Record<string, unknown>;
  }) {
    const rate = values.rate ?? 1900;
    const gross = values.net + values.tax;
    const payment = {
      status: "balanced",
      openAmount: 0,
      paidDate: null,
      items: [
        {
          type: "partPaymentFinancialTransaction",
          date: `${year}-01-12`,
          amount: -gross,
        },
      ],
    };
    const [row] = await sql`insert into lexoffice_vouchers (source, lexoffice_id, import_id, type, direction, number, date, due_date, status,
        contact_name, net, tax, gross, taxes, categories, payment, raw)
      values ('lexoffice', ${values.lexofficeId ?? crypto.randomUUID()}, (select id from lexoffice_imports limit 1), ${values.type},
        ${values.direction}, ${values.number}, ${`${alt}-12-15`}, ${`${alt}-12-29`}, 'paid', 'Kontor Hansen',
        ${values.net}, ${values.tax}, ${gross}, ${JSON.stringify(values.taxes ?? [{ rate, net: values.net, tax: values.tax }])}::jsonb,
        ${JSON.stringify(values.category ? [{ categoryId: "x", name: values.category, rate, net: values.net, tax: values.tax }] : [])}::jsonb,
        ${JSON.stringify(payment)}::jsonb, ${JSON.stringify(values.raw ?? {})}::jsonb)
      returning id`;
    const sha = await storage.storeFile(PDF);
    await sql`insert into lexoffice_voucher_files (voucher_id, role, filename, mime_type, sha256, size)
      values (${row!.id}, 'pdf', ${`${values.number}.pdf`}, 'application/pdf', ${sha}, ${PDF.byteLength})`;
    return row!.id as string;
  }

  async function pay(reference: string, amount: string) {
    await bank.importStatement(
      actor,
      {
        bytes: dkbCsv([
          [
            `12.01.${String(year).slice(2)}`,
            `12.01.${String(year).slice(2)}`,
            "Gebucht",
            "Kontor Hansen",
            "Testfirma",
            reference,
            "Umsatz",
            "DE02100100100006820101",
            amount,
            "",
            "",
            "",
          ],
        ]),
        filename: `${reference}.csv`,
      },
      null,
    );
    const [tx] = await sql`select id from bank_transactions order by created_at desc limit 1`;
    return tx!.id as string;
  }

  /** Alle Kennzahlen des Januars, in denen Haben etwas meldet */
  async function januar() {
    const f = await figures.computeVatFigures({ year, month: 1 });
    return {
      kz81: f.kz81,
      tax81: f.tax81,
      kz86: f.kz86,
      tax86: f.tax86,
      kz66: f.kz66,
    };
  }
  const nichts = { kz81: 0, tax81: 0, kz86: 0, tax86: 0, kz66: 0 };

  /** Rechnung RE-9 (500 € netto) und Gutschrift GS-9 (100 € netto) dazu, beide am Stichtag offen und übernommen */
  async function rechnungMitGutschrift() {
    // Anschrift für das Storno in Haben (validateForFormat)
    const address = { name: "Kontor Hansen", street: "Kehrwieder 2", zip: "20457", city: "Hamburg", countryCode: "DE" };
    await gutschrift({ type: "invoice", direction: "einnahme", number: "RE-9", net: 50_000, tax: 9_500, lexofficeId: "re-9", raw: { address } });
    await gutschrift({
      type: "creditnote",
      direction: "einnahme",
      number: "GS-9",
      net: -10_000,
      tax: -1_900,
      raw: { address, relatedVouchers: [{ id: "re-9", voucherNumber: "RE-9", voucherType: "invoice" }] },
    });
    expect(await legacy.takeOverAll(actor)).toEqual([{ number: "RE-9" }, { number: "GS-9" }]);
    const [re] = await sql`select id from invoices where number = 'RE-9'`;
    const [gs] = await sql`select id, corrects_id from invoices where number = 'GS-9'`;
    expect(gs!.corrects_id).toBe(re!.id);
    return { re: re!.id as string, gs: gs!.id as string };
  }

  async function saldo(konto: string) {
    const [row] = await sql`select coalesce(sum(debit) - sum(credit), 0) as saldo from journal_lines where account = ${konto}`;
    return Number(row!.saldo);
  }

  async function ohneAbweichung() {
    const abgleich = await import("../auswertungen/abgleich.ts");
    expect(abgleich.abweichungen((await abgleich.abgleichJahr(year, heute())).zeilen)).toEqual([]);
  }

  describe.each(["SKR03", "SKR04"] as const)("%s", (kontenrahmen) => {
    const k = K[kontenrahmen];

    it.each(["ist", "soll"] as const)("%s: Storno der Rechnung in Haben nimmt Rechnung und übernommene Gutschrift zurück", async (versteuerung) => {
      await setup(kontenrahmen, versteuerung);
      const { re } = await rechnungMitGutschrift();
      const { cancelInvoice } = await import("../rechnungen/index.ts");
      await cancelInvoice(actor, re, `${year}-01-20`);
      expect(await bank.openItems()).toEqual([]);
      expect(await saldo(k.forderung)).toBe(0);
      expect(await saldo(k.nichtFaellig)).toBe(0);
      // Soll: Das Altprogramm hat 400 € netto gemeldet (Rechnung minus Gutschrift); das Storno nimmt genau das zurück. Ist:
      // nichts bezahlt, nichts zu melden
      expect(await januar()).toEqual(versteuerung === "soll" ? { ...nichts, kz81: -40_000, tax81: -7_600 } : nichts);
      await ohneAbweichung();
    });

    it.each(["ist", "soll"] as const)("%s: Zahlung des Rests und Verrechnung mit der übernommenen Gutschrift", async (versteuerung) => {
      await setup(kontenrahmen, versteuerung);
      const { re, gs } = await rechnungMitGutschrift();
      const transactionId = await pay("RE-9", "476,00");
      await bank.allocate(actor, { kind: "invoice", transactionId, invoiceId: re, amount: 47_600 });
      const { settleInvoices } = await import("../rechnungen/index.ts");
      // Verrechnet wird nie in der Zukunft; der 1. Januar ist an jedem Tag des Jahres vorbei
      await settleInvoices(actor, { invoiceId: re, counterInvoiceId: gs, amount: 11_900, date: `${year}-01-01`, note: "GS-9" });
      expect(await bank.openItems()).toEqual([]);
      expect(await saldo(k.forderung)).toBe(0);
      expect(await saldo(k.nichtFaellig)).toBe(0);
      expect(await januar()).toEqual(versteuerung === "ist" ? { ...nichts, kz81: 40_000, tax81: 7_600 } : nichts);
      expect((await reports.euerForYear(year)).totalEinnahmen).toBe(47_600);
      await ohneAbweichung();
    });

    it.each(["ist", "soll"] as const)("%s: Zahlung der Rechnung, dann Rückzahlung der Gutschrift", async (versteuerung) => {
      await setup(kontenrahmen, versteuerung);
      const { re, gs } = await rechnungMitGutschrift();
      const zahlung = await pay("RE-9", "595,00");
      await bank.allocate(actor, { kind: "invoice", transactionId: zahlung, invoiceId: re, amount: 59_500 });
      const rueck = await pay("GS-9", "-119,00");
      await bank.allocate(actor, { kind: "invoice", transactionId: rueck, invoiceId: gs, amount: -11_900 });
      expect(await bank.openItems()).toEqual([]);
      expect(await saldo(k.forderung)).toBe(0);
      expect(await saldo(k.nichtFaellig)).toBe(0);
      expect(await januar()).toEqual(versteuerung === "ist" ? { ...nichts, kz81: 40_000, tax81: 7_600 } : nichts);
      expect((await reports.euerForYear(year)).totalEinnahmen).toBe(47_600);
      await ohneAbweichung();
    });
  });
});
