import { ACCOUNTS } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

// Kaution als Position (#1664): 100 € Miete, 19 € Umsatzsteuer, 200 € Kaution. Verbindlichkeit statt Erlös (1732/3550), kein Entgelt
// (§ 10 Abs. 1 UStG), im Journal, in Voranmeldung, EÜR und Bilanz
describe.skipIf(!testDatabaseUrl)("Kaution auf der Rechnung (Postgres, #1664)", () => {
  let sql: postgres.Sql;
  let invoices: typeof import("./index.ts");
  let bank: typeof import("../bank/index.ts");
  let contacts: typeof import("../stammdaten/index.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let reports: typeof import("../auswertungen/index.ts");
  let accounting: typeof import("../buchhaltung/index.ts");
  let contactId: string;
  const actor = "kaution-test";
  const iban = "DE89370400440532013000";

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    bank = await import("../bank/index.ts");
    contacts = await import("../stammdaten/index.ts");
    vat = await import("../umsatzsteuer/index.ts");
    reports = await import("../auswertungen/index.ts");
    accounting = await import("../buchhaltung/index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });
  beforeEach(async () => {
    await leeren(sql)`truncate seals, audit_log, company, invoices, invoice_number_counters, contacts, journal_entries,
      allocations, write_offs, bank_transactions, bank_imports, bank_accounts, cash_entries cascade`;
    await sql`insert into company (id, name, rechtsform, strasse, plz, ort, email, telefon, steuernummer, bundesland, iban, kontenrahmen, versteuerung)
      values (1, 'Testverleih', 'einzelunternehmen', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '0941 1',
      '198/113/10010', 'BY', ${iban}, 'SKR03', 'ist')`;
    const contact = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Erika Mustermann",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "kunde@example.com",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    contactId = contact.id;
  });

  const miete = { description: "Miete Lastenrad", quantity: 1000, unit: "Psch.", unitPrice: 10_000, taxRate: 1900 };
  const kaution = { description: "Kaution Lastenrad", quantity: 1000, unit: "Psch.", unitPrice: 20_000, taxRate: 0, kaution: true };
  const entwurf = (lines: object[] = [miete, kaution], extra: object = {}) =>
    invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-01-20",
      serviceFrom: "2026-01-20",
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: lines as never,
      ...extra,
    });
  const rechnung = async (lines?: object[], extra?: object) => invoices.finalizeInvoice(actor, (await entwurf(lines, extra)).id, kleinunternehmerStand);

  async function pay(invoiceId: string, date: string, amount: number) {
    const tag = `${date.slice(8)}.${date.slice(5, 7)}.${date.slice(2, 4)}`;
    const purpose = `Zahlung ${date} ${amount}`;
    const euro = `${Math.trunc(amount / 100)},${String(Math.abs(amount) % 100).padStart(2, "0")}`;
    const csv =
      `"Girokonto";"${iban}"\n\n` +
      `"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n` +
      `"${tag}";"${tag}";"Gebucht";"Erika Mustermann";"Testverleih";"${purpose}";"Überweisung";"DE02120300000000202051";"${euro}";"";"";""\n`;
    await bank.importStatement(actor, { bytes: new TextEncoder().encode(csv), filename: `${purpose}.csv` }, null);
    const [transaction] = await sql`select id from bank_transactions where purpose = ${purpose}`;
    await bank.allocate(actor, { kind: "invoice", transactionId: transaction!.id, invoiceId, amount });
  }
  const saldo = async (account: string, to = "2026-12-31") =>
    (await accounting.saldenliste({ from: "2026-01-01", to })).find((row) => row.account === account)?.saldo ?? 0;
  const ust = async (month: number) => {
    const { kz81, tax81 } = await vat.computeVatFigures({ year: 2026, month });
    return [kz81, tax81];
  };
  async function stimmig() {
    expect((await reports.checkIntegrity("2026-12-31")).abgleich.abweichungen).toEqual([]);
    expect(await sql`select * from haben_integrity_problems(100)`).toEqual([]);
  }

  const faelle = (["SKR03", "SKR04"] as const).flatMap((frame) =>
    (["ist", "soll"] as const).flatMap((mode) => (["einzelunternehmen", "gmbh"] as const).map((form) => ({ frame, mode, form }))),
  );
  it.each(faelle)(
    "$frame, $mode, $form: Teilzahlung und Rest, Kaution bleibt Verbindlichkeit",
    async ({ frame, mode, form }) => {
      await sql`update company set rechtsform = ${form}, kontenrahmen = ${frame}, versteuerung = ${mode}`;
      const konten = ACCOUNTS[frame];
      const final = await rechnung();
      expect(final).toMatchObject({ net: 10_000, tax: 1_900, gross: 31_900 });
      expect(await sql`select rate, base, tax from invoice_taxes where invoice_id = ${final.id}`).toEqual([{ rate: 1900, base: 10_000, tax: 1_900 }]);
      expect(await saldo(konten.erhalteneKautionen)).toBe(-20_000);
      expect(await saldo(konten.forderungen)).toBe(31_900);

      // Halbe Zahlung: Die Hälfte des Entgelts ist vereinnahmt
      await pay(final.id, "2026-02-13", 15_950);
      await pay(final.id, "2026-03-13", 15_950);
      expect(await Promise.all([1, 2, 3].map(ust))).toEqual(
        mode === "soll"
          ? [
              [10_000, 1_900],
              [0, 0],
              [0, 0],
            ]
          : [
              [0, 0],
              [5_000, 950],
              [5_000, 950],
            ],
      );
      expect(await saldo(konten.forderungen)).toBe(0);
      expect(await saldo(konten.erhalteneKautionen)).toBe(-20_000);
      expect(await saldo(konten.erloese[1900])).toBe(-10_000);
      expect(await saldo(konten.ust[1900])).toBe(-1_900);
      if (form === "einzelunternehmen") {
        const euer = await reports.euerForYear(2026);
        const betrag = (key: string) => euer.einnahmen.find((row) => row.key === key)?.amount;
        expect([betrag("einnahmenSteuerpflichtig"), betrag("vereinnahmteUst")]).toEqual([10_000, 1_900]);
        expect((await reports.euerAbgleich(2026)).zeilen.filter((row) => row.journal !== row.quelle)).toEqual([]);
      }
      await stimmig();
    },
    30_000,
  );

  it.each(["einzelunternehmen", "gmbh"])(
    "%s: Storno nimmt auch die Kaution zurück",
    async (form) => {
      await sql`update company set rechtsform = ${form}, versteuerung = 'soll'`;
      const final = await rechnung();
      const storno = await invoices.cancelInvoice(actor, final.id, "2026-01-25");
      expect(storno).toMatchObject({ net: -10_000, tax: -1_900, gross: -31_900 });
      expect(await sql`select kaution from invoice_lines where invoice_id = ${storno.id} order by position`).toEqual([{ kaution: null }, { kaution: true }]);
      for (const konto of [ACCOUNTS.SKR03.erhalteneKautionen, ACCOUNTS.SKR03.forderungen, ACCOUNTS.SKR03.erloese[1900]]) expect(await saldo(konto)).toBe(0);
      await stimmig();
    },
    30_000,
  );

  // Vor der Leistung ist der Anspruch schwebend (§ 252 Abs. 1 Nr. 4 HGB): In der Bilanz steht nur, was schon gezahlt ist
  describe.each(faelle.filter(({ form }) => form === "gmbh"))("$frame, $mode, $form: Leistung nach dem Rechnungsdatum", ({ frame, mode }) => {
    const konten = ACCOUNTS[frame];
    beforeEach(async () => {
      await sql`update company set rechtsform = 'gmbh', kontenrahmen = ${frame}, versteuerung = ${mode}`;
    });
    const stand = (to: string) => Promise.all([konten.forderungen, konten.erhalteneKautionen, konten.erhalteneAnzahlungen].map((konto) => saldo(konto, to)));

    it("bilanziert vor der Leistung nur die gezahlte Kaution", async () => {
      const final = await rechnung(undefined, { serviceFrom: "2026-03-01" });
      expect(await stand("2026-01-31")).toEqual([0, 0, 0]);
      await stimmig();
      await pay(final.id, "2026-02-13", 15_950);
      expect(await stand("2026-02-28")).toEqual([0, -10_000, -5_000]);
      expect(await stand("2026-03-31")).toEqual([15_950, -20_000, 0]);
      await stimmig();
      await pay(final.id, "2026-03-13", 15_950);
      expect(await stand("2026-03-31")).toEqual([0, -20_000, 0]);
      await stimmig();
    }, 30_000);

    it("Storno und Ausfall vor der Leistung lassen nichts stehen", async () => {
      const storniert = await rechnung(undefined, { serviceFrom: "2026-03-01" });
      await invoices.cancelInvoice(actor, storniert.id, "2026-02-05");
      const ausgefallen = await rechnung(undefined, { serviceFrom: "2026-03-01" });
      await bank.writeOff(actor, { invoiceId: ausgefallen.id, kind: "forderungsausfall", amount: 31_900, date: "2026-02-10" });
      expect(await stand("2026-02-28")).toEqual([0, 0, 0]);
      expect(await stand("2026-12-31")).toEqual([0, 0, 0]);
      await stimmig();
    }, 30_000);
  });

  it("Kleinunternehmer: Umsatz ohne Kaution", async () => {
    await sql`update company set kleinunternehmer = true`;
    const final = await rechnung([{ ...miete, taxRate: 0 }, kaution], { taxTreatment: "kleinunternehmer" });
    expect(final).toMatchObject({ net: 10_000, tax: 0, gross: 30_000, taxTreatment: "kleinunternehmer" });
    await pay(final.id, "2026-02-13", 30_000);
    expect(await saldo(ACCOUNTS.SKR03.erhalteneKautionen)).toBe(-20_000);
    expect(await saldo(ACCOUNTS.SKR03.forderungen)).toBe(0);
    // § 19 Abs. 2 UStG: Zum Gesamtumsatz zählt nur das Entgelt
    expect((await reports.gesamtumsatzForYear(2026)).included).toBe(10_000);
    await stimmig();
  }, 30_000);

  it("Forderungsausfall mindert die Kaution anteilig, Skonto und Korrektur lehnt Haben ab", async () => {
    const final = await rechnung();
    await expect(bank.writeOff(actor, { invoiceId: final.id, kind: "skonto", amount: 638, date: "2026-02-01" })).rejects.toThrow(/Kaution/);
    await expect(invoices.createCorrection(actor, final.id, "2026-02-01")).rejects.toThrow(/Kaution/);
    await bank.writeOff(actor, { invoiceId: final.id, kind: "forderungsausfall", amount: 31_900, date: "2026-02-01" });
    expect(await saldo(ACCOUNTS.SKR03.forderungen)).toBe(0);
    expect(await saldo(ACCOUNTS.SKR03.erhalteneKautionen)).toBe(0);
    await stimmig();
  }, 30_000);

  it("steht im DATEV-Export auf dem Kautionskonto", async () => {
    await rechnung();
    await reports.saveDatevNumbers(actor, { beraterNr: "12345", mandantNr: "123" });
    const { datevAccountTotals, parseDatevBuchungsstapel } = await import("@haben/import");
    const konten = datevAccountTotals(parseDatevBuchungsstapel((await reports.datevExport(2026)).bytes).bookings);
    expect(konten.find((k) => k.account === ACCOUNTS.SKR03.erhalteneKautionen)).toMatchObject({ debit: 0, credit: 20_000 });
  }, 30_000);

  it("lehnt nur Kaution beim Festschreiben ab und eine Kaution mit Umsatzsteuer schon im Entwurf", async () => {
    const nur = await entwurf([kaution]);
    await expect(invoices.finalizeInvoice(actor, nur.id, kleinunternehmerStand)).rejects.toThrow(/Kaution/);
    await expect(entwurf([miete, { ...kaution, taxRate: 1900 }])).rejects.toThrow();
  });

  it("die Datenbank nimmt keine Kaution mit Steuersatz an", async () => {
    const { id } = await entwurf();
    await expect(sql`update invoice_lines set tax_rate = 1900 where invoice_id = ${id} and kaution`).rejects.toThrow(/invoice_lines_kaution/);
  });

  it("eine Kopie behält die Kaution", async () => {
    const kopie = await invoices.copyInvoice(actor, (await rechnung()).id, "2026-03-01");
    expect(kopie).toMatchObject({ net: 10_000, tax: 1_900, gross: 31_900 });
  }, 30_000);
});
