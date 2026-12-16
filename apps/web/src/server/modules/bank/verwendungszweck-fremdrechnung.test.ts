import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Verwendungszweck (BT-83) einer Rechnung aus dem Fremdsystem im Bankabgleich (#2554): Bestell- und Auftragsnummer und
 * Verwendungszweck landen an der Rechnung, der Abgleich findet die Rechnung über den Verwendungszweck, auch auf einem
 * PayPal-Konto in der Sammelbestätigung, und bucht dasselbe wie das Zuordnen von Hand. In SKR03 und SKR04, Ist und Soll.
 */

const VARIANTEN = [
  ["SKR03", "ist"],
  ["SKR03", "soll"],
  ["SKR04", "ist"],
  ["SKR04", "soll"],
] as const;

describe.skipIf(!testDatabaseUrl)("Verwendungszweck einer Rechnung aus dem Fremdsystem im Abgleich (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let bestaetigen: typeof import("./bestaetigen.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  const pdf = new TextEncoder().encode("%PDF-1.7\n% Original aus dem Shop\n");

  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("./index.ts");
    bestaetigen = await import("./bestaetigen.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: string, versteuerung: string) {
    await leeren(sql)`truncate write_offs, allocations, bank_transactions, bank_imports, bank_accounts, journal_lines, journal_entries,
      invoice_lines, invoices, invoice_number_counters, contact_versions, contacts, documents, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen,
                                   payment_term_days, rechtsform, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, 14, 'einzelunternehmen', false)`;
  }

  async function kunde() {
    const { id } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Musterkunde GmbH",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    return id;
  }

  const uebernehmen = (contactId: string, number: string, paymentReference: string, over: Record<string, unknown> = {}) =>
    invoices.adoptForeignInvoice(
      actor,
      {
        number,
        issueDate: "2026-11-02",
        dueDate: "2026-11-16",
        contactId,
        taxes: [{ rate: 1900, net: 10_000, tax: 1_900 }],
        paymentReference,
        ...over,
      },
      pdf,
      kleinunternehmerStand,
    );

  async function vorschlag(purpose: string) {
    const konten = await bank.listAccounts();
    const rows = await bank.listTransactions(
      konten.map((k) => k.id),
      "offen",
      "",
    );
    const { mitHinweisen } = await import("./umsatzauswahl.ts");
    const mit = await mitHinweisen(rows, await bank.openItems(), await bank.ownAccounts(), konten);
    return mit.find((r) => r.purpose === purpose)?.bestaetigung ?? null;
  }

  const idVon = async (purpose: string) => (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${purpose}`)[0]!.id;

  async function buchungszeilen(vorher: Set<string>) {
    const rows = await sql<{ id: string; zeilen: string }[]>`
      select e.id, string_agg(l.account || ':' || l.debit || ':' || l.credit, ' ' order by l.account, l.debit, l.credit) as zeilen
        from journal_entries e join journal_lines l on l.entry_id = e.id where e.source_type = 'allocation' group by e.id`;
    return rows.filter((r) => !vorher.has(r.id)).map((r) => r.zeilen);
  }
  const alleBuchungen = async () => new Set((await sql<{ id: string }[]>`select id from journal_entries`).map((r) => r.id));

  it.each(VARIANTEN)(
    "speichert die Referenzen und bestätigt auf PayPal über den Verwendungszweck wie Zuordnen von Hand (%s, %s)",
    async (kontenrahmen, versteuerung) => {
      await firma(kontenrahmen, versteuerung);
      const contactId = await kunde();
      // Zwei Rechnungen über denselben Betrag; nur der Verwendungszweck unterscheidet sie
      const erste = await uebernehmen(contactId, "SHOP-1041", "Shop-Bestellung 2026-1041-BX");
      const zweite = await uebernehmen(contactId, "SHOP-1042", "Shop-Bestellung 2026-1042-AX", {
        buyerOrderReference: "PO-77812",
        sellerOrderReference: "AU-1042",
      });
      const dritte = await uebernehmen(contactId, "SHOP-1043", "Shop-Bestellung 2026-1043-CX");

      const [zeile] = await sql`select buyer_order_reference, seller_order_reference, payment_reference from invoices where id = ${zweite.id}`;
      expect(zeile).toEqual({ buyer_order_reference: "PO-77812", seller_order_reference: "AU-1042", payment_reference: "Shop-Bestellung 2026-1042-AX" });
      const [eigene] = await sql`select count(*)::int as n from invoices where payment_reference <> '' and external_source is null`;
      expect(eigene!.n).toBe(0);

      const konto = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
      const csv = [
        "Datum,Name,Typ,Status,Währung,Brutto,Gebühr,Netto,Transaktionscode,Rechnungsnummer",
        '05.11.2026,Erika Beispiel,Website-Zahlung,Abgeschlossen,EUR,"119,00","-2,50","116,50",PP1,Shop-Bestellung 2026-1042-AX',
        '06.11.2026,Erika Beispiel,Website-Zahlung,Abgeschlossen,EUR,"119,00","-2,50","116,50",PP2,Shop-Bestellung 2026-1043-CX',
      ].join("\n");
      expect(await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "paypal.csv" }, konto.id)).toMatchObject({ added: 4 });
      const zweck = "Website-Zahlung · Shop-Bestellung 2026-1042-AX · PP1";
      const zweckDritte = "Website-Zahlung · Shop-Bestellung 2026-1043-CX · PP2";

      const detail = await bank.transactionDetail(await idVon(zweck));
      expect(detail?.suggestions[0]).toMatchObject({ item: { id: zweite.id }, reasons: ["Betrag stimmt exakt", "Verwendungszweck der Rechnung"] });
      expect(await vorschlag(zweck)).toMatchObject({ input: { kind: "invoice", invoiceId: zweite.id, amount: 11_900 } });

      // Bestätigen bucht dasselbe wie das Zuordnen von Hand
      const vorher = await alleBuchungen();
      await bestaetigen.bestaetigeVorschlaege(actor, [await idVon(zweck)]);
      const bestaetigt = await buchungszeilen(vorher);
      const dazwischen = await alleBuchungen();
      await bank.allocate(actor, { kind: "invoice", transactionId: await idVon(zweckDritte), invoiceId: dritte.id, amount: 11_900 });
      expect(bestaetigt).toHaveLength(1);
      expect(bestaetigt).toEqual(await buchungszeilen(dazwischen));

      const offen = (await invoices.listInvoices("2026-12-31")).filter((i) => i.open > 0).map((i) => i.id);
      expect(offen).toEqual([erste.id]);
    },
    60_000,
  );

  it("ein Verwendungszweck an zwei offenen Rechnungen zählt bei keiner", async () => {
    await firma("SKR03", "soll");
    const contactId = await kunde();
    await uebernehmen(contactId, "SHOP-2001", "Vorkasse Onlineshop");
    await uebernehmen(contactId, "SHOP-2002", "Vorkasse Onlineshop", { taxes: [{ rate: 1900, net: 20_000, tax: 3_800 }] });
    const konto = await bank.createProviderAccount(actor, { name: "PayPal", provider: "paypal" });
    const csv = [
      "Datum,Name,Typ,Status,Währung,Brutto,Gebühr,Netto,Transaktionscode,Rechnungsnummer",
      '05.11.2026,Erika Beispiel,Website-Zahlung,Abgeschlossen,EUR,"119,00","-2,50","116,50",PP1,Vorkasse Onlineshop',
    ].join("\n");
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: "paypal.csv" }, konto.id);
    const zweck = "Website-Zahlung · Vorkasse Onlineshop · PP1";

    const detail = await bank.transactionDetail(await idVon(zweck));
    expect(detail?.suggestions.flatMap((s) => s.reasons)).not.toContain("Verwendungszweck der Rechnung");
    expect(await vorschlag(zweck)).toBeNull();
  }, 30_000);
});
