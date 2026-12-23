import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Nachfrage vor dem Festschreiben bei einem Anteil zu 0 % auf „Regulär“ (#3550): Er zählt als Umsatz nach § 12 Abs. 3
 * UStG (Kz 87). Ohne Bestätigung bleibt der Entwurf, mit ihr wird wie bisher gebucht.
 */
describe.skipIf(!testDatabaseUrl)("Nachfrage bei 0 % vor dem Festschreiben (Postgres, #3550)", () => {
  let invoices: typeof import("./index.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let jahr: typeof import("../jahreserklaerung/ust-erklaerung.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  const actor = "nullsatz";

  beforeAll(async () => {
    sql = await setupTestDb();
    invoices = await import("./index.ts");
    vat = await import("../umsatzsteuer/index.ts");
    jahr = await import("../jahreserklaerung/ust-erklaerung.ts");
    contacts = await import("../stammdaten/contacts.ts");
    bank = await import("../bank/index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function kunde(kontenrahmen: "SKR03" | "SKR04", versteuerung: "soll" | "ist") {
    await leeren(sql)`truncate vat_return_submissions, vat_return_filings, vat_returns, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, journal_lines, journal_entries, invoice_lines, invoices, invoice_number_counters, contact_versions, contacts,
      company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010',
              'DE123456789', 'BY', 'DE89370400440532013000', ${versteuerung}, ${kontenrahmen})`;
    return contacts.createContact(actor, {
      kundennummer: "",
      name: "Familie Sonnenschein",
      strasse: "Hafenstraße 5",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "a@b.example",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
  }

  /** Zahlungseingang aus einem Kontoauszug, der Rechnung zugeordnet: Bei Ist-Versteuerung zählt dieser Monat */
  async function bezahlen(invoiceId: string, datum: string, betrag: string) {
    const kopf = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"\n`;
    const zeile = [datum, datum, "Gebucht", "Sonnenschein", "Testfirma", "Zahlung", "Eingang", "DE02100100100006820101", betrag, "", "", ""];
    const bytes = new TextEncoder().encode(`${kopf}${zeile.map((c) => `"${c}"`).join(";")}\n`);
    await bank.importStatement(actor, { bytes, filename: "umsaetze.csv" }, null);
    const [tx] = await sql`select id, amount from bank_transactions`;
    await bank.allocate(actor, { kind: "invoice", transactionId: tx!.id, invoiceId, amount: Number(tx!.amount) });
  }

  type Zeile = { netto: number; satz: 0 | 700 | 1900 };

  async function entwurf(contactId: string, zeilen: Zeile[], extra: Record<string, unknown> = {}) {
    return invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-09-20",
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: zeilen.map((z) => ({ description: "Leistung", quantity: 1000, unit: "Psch." as const, unitPrice: z.netto, taxRate: z.satz })),
      ...extra,
    });
  }

  const BEISPIEL: Zeile[] = [
    { netto: 100_000, satz: 1900 },
    { netto: 12_000, satz: 0 },
  ];
  const festschreiben = (id: string, nullsatz?: true) => invoices.finalizeInvoice(actor, id, kleinunternehmerStand, { nullsatz });
  const buchungen = async () => (await sql`select count(*)::int as n from journal_entries`)[0]!.n as number;

  // Soll: Monat des Rechnungsdatums. Ist: Monat der Zahlung
  const FAELLE = [
    { kontenrahmen: "SKR03", versteuerung: "soll", konto: "8290", monat: 9 },
    { kontenrahmen: "SKR04", versteuerung: "ist", konto: "4290", monat: 10 },
  ] as const;

  for (const fall of FAELLE) {
    it(`${fall.kontenrahmen}, ${fall.versteuerung}: fragt nach, ohne Bestätigung bleibt der Entwurf; danach ${fall.konto} mit USt0 und Kz 87`, async () => {
      const { id: contactId } = await kunde(fall.kontenrahmen, fall.versteuerung);
      const draft = await entwurf(contactId, BEISPIEL);

      await expect(festschreiben(draft.id)).rejects.toMatchObject({ name: "NullsatzError", netto: 12_000 });
      const [offen] = await sql`select status, number from invoices where id = ${draft.id}`;
      expect(offen).toMatchObject({ status: "draft", number: null });
      expect(await buchungen()).toBe(0);

      expect((await festschreiben(draft.id, true)).status).toBe("final");
      if (fall.versteuerung === "ist") await bezahlen(draft.id, "05.10.26", "1.310,00");
      const zeilen = await sql`select account, tax_code from journal_lines where tax_code = 'USt0'`;
      expect(zeilen.map((z) => z.account)).toContain(fall.konto);
      expect(await vat.saveDraft(actor, { year: 2026, month: fall.monat }, { mode: "berechnet" })).toMatchObject({ kz87: 12_000 });
      expect((await jahr.ustYear(2026)).figures.base0).toBe(12_000);
    });
  }

  it("fragt nicht bei 19 % und 7 %, bei anderer Behandlung und bei Positionen zu 0 %, die sich aufheben", async () => {
    const { id: contactId } = await kunde("SKR03", "soll");
    const ohneNachfrage = [
      await entwurf(contactId, [
        { netto: 100_000, satz: 1900 },
        { netto: 10_000, satz: 700 },
      ]),
      await entwurf(contactId, [{ netto: 50_000, satz: 0 }], { taxTreatment: "nicht_steuerbar" }),
      await entwurf(contactId, [
        { netto: 100_000, satz: 1900 },
        { netto: 5_000, satz: 0 },
        { netto: -5_000, satz: 0 },
      ]),
      await entwurf(contactId, [
        { netto: 100_000, satz: 1900 },
        { netto: 0, satz: 0 },
      ]),
    ];
    for (const draft of ohneNachfrage) expect((await festschreiben(draft.id)).status).toBe("final");
  });

  it("fragt bei der Rechnungskorrektur eines Anteils zu 0 %, nicht beim Storno", async () => {
    const { id: contactId } = await kunde("SKR04", "soll");
    const original = await festschreiben((await entwurf(contactId, BEISPIEL)).id, true);

    const [nullsatz] = await sql`select id from invoice_lines where invoice_id = ${original.id} and tax_rate = 0`;
    const korrektur = await invoices.createCorrection(actor, original.id, "2026-09-25", { kind: "positionen", lineIds: [nullsatz!.id as string] });
    await expect(festschreiben(korrektur.id)).rejects.toMatchObject({ name: "NullsatzError", netto: -12_000 });
    await invoices.deleteDraft(actor, korrektur.id);

    expect((await invoices.cancelInvoice(actor, original.id, "2026-09-26")).status).toBe("final");
  });
});
