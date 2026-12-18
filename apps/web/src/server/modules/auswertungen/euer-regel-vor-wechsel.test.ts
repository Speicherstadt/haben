import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "./test-umsatz-stand.ts";

/*
 * EÜR einer Zahlung als Kleinunternehmer auf eine Rechnung ohne Umsatzsteuer (#2938), Anleitung zur Anlage EÜR 2026, Zeile 12:
 * Vor dem Übergang zur Kleinunternehmerregelung ausgeführte Umsätze gehören in die Zeilen 15 bis 17, ohne Umsatzsteuer in
 * Zeile 16, nicht in Zeile 12 und damit auch nicht in Zeile 13 („davon“). Was bis zur Überschreitung der Grenze vereinnahmt
 * wird, bleibt in Zeile 12. Befreiung nach § 4 und Leistungsort im Drittland je ausdrücklich erfasst.
 */
describe.skipIf(!testDatabaseUrl)("EÜR nach dem Wechsel zum Kleinunternehmer (Postgres, #2938)", () => {
  let sql: postgres.Sql;
  let company: typeof import("../stammdaten/company.ts");
  let guard: typeof import("./settings-guard.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let cash: typeof import("../bank/index.ts");
  let reports: typeof import("./reports.ts");
  let annual: typeof import("../jahreserklaerung/annual.ts");
  let vorWechsel: typeof import("./regel-vor-wechsel.ts");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  const year = Number(today.slice(0, 4));
  const actor = "test:euer-regel-vor-wechsel";

  beforeAll(async () => {
    sql = await setupTestDb();
    company = await import("../stammdaten/company.ts");
    guard = await import("./settings-guard.ts");
    contacts = await import("../stammdaten/contacts.ts");
    invoices = await import("../rechnungen/index.ts");
    cash = await import("../bank/index.ts");
    reports = await import("./reports.ts");
    annual = await import("../jahreserklaerung/annual.ts");
    vorWechsel = await import("./regel-vor-wechsel.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate write_offs, allocations, cash_entries, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, vat_return_submissions, vat_returns, einrichtung, company, seals, audit_log,
      audit_chain cascade`;
  });

  type Art = "steuerfrei" | "drittland";

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", kleinunternehmer: boolean, art: Art) {
    const input = company.companySchema.parse({
      ...(await company.loadCompany()),
      name: "Musterbetrieb Test",
      strasse: "Musterstraße 1",
      plz: "93047",
      ort: "Regensburg",
      email: "rechnung@example.com",
      steuernummer: "198/113/10010",
      bundesland: "BY",
      iban: "DE89370400440532013000",
      ustId: "DE123456789",
      kleinunternehmer,
      kontenrahmen,
      versteuerung,
    });
    await guard.saveCompany(actor, input, today);
    const inland = art === "steuerfrei";
    const { id: kunde } = await contacts.createContact(actor, {
      kundennummer: "",
      name: inland ? "Musterkunde GmbH" : "Example Inc.",
      strasse: "Beispielweg 2",
      plz: inland ? "93047" : "10001",
      ort: inland ? "Regensburg" : "New York",
      land: inland ? "DE" : "US",
      email: "kunde@example.com",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    return { input, kunde };
  }

  /** Rechnung über 1.000 € ohne Umsatzsteuer, festgeschrieben und bar bezahlt */
  async function bezahlt(contactId: string, art: Art, issueDate: string, serviceTo: string, zahlung: string, befreiung: { number: string; letter?: string }) {
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate,
      serviceFrom: null,
      serviceTo,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: 1_000_00, taxRate: 0 }],
      taxTreatment: art,
      exemptionReason: "",
      taxDetails: {
        exemption: art === "steuerfrei" ? befreiung : null,
        ancillary: null,
        foreignPlace: art === "drittland" ? { country: "US", noForeignVat: true } : null,
        assetDisposal: false,
      },
    });
    const final = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    expect(final).toMatchObject({ status: "final", taxTreatment: art, net: 1_000_00, tax: 0 });
    await cash.createCashInvoiceEntry(actor, { invoiceId: final.id, date: zahlung, amount: 1_000_00 }, today);
  }

  const zeilen = async (jahr: number) => {
    const euer = await reports.euerForYear(jahr);
    const zeile = (key: string) => euer.einnahmen.find((z) => z.key === key)?.amount ?? 0;
    const zeile13 = (await annual.euerYear(jahr)).figures.kleinunternehmerAbzuege ?? 0;
    return { zeile12: zeile("einnahmenKleinunternehmer"), zeile13, zeile16: zeile("einnahmenSteuerfrei") };
  };

  it.each([
    ["SKR03", "ist", "steuerfrei"],
    ["SKR04", "soll", "drittland"],
  ] as const)(
    "%s, %s, %s: Leistung im Jahr vor dem Wechsel, als Kleinunternehmer bezahlt: Zeile 16, nicht 12 und nicht 13",
    async (kontenrahmen, versteuerung, art) => {
      const { input, kunde } = await firma(kontenrahmen, versteuerung, false, art);
      await guard.saveCompany(actor, { ...input, kleinunternehmer: true }, today);
      await bezahlt(kunde, art, today, `${year - 1}-12-15`, today, { number: "12", letter: "a" });
      expect(await zeilen(year)).toEqual({ zeile12: 0, zeile13: 0, zeile16: 1_000_00 });
    },
  );

  // Grenze im Juli überschritten (§ 19 Abs. 1 Satz 1 UStG, Abschn. 19.7 Abs. 1 Satz 2 und 3 UStAE): Regelbesteuerung ab 01.07. (#2772)
  it.each([
    ["SKR03", "ist", "steuerfrei"],
    ["SKR04", "soll", "drittland"],
  ] as const)(
    "%s, %s, %s: als Kleinunternehmer im März ausgeführt und im April bezahlt, Regelbesteuerung erst ab Juli: Zeile 12",
    async (kontenrahmen, versteuerung, art) => {
      const vorjahr = year - 1;
      const { input, kunde } = await firma(kontenrahmen, versteuerung, true, art);
      await bezahlt(kunde, art, `${vorjahr}-03-10`, `${vorjahr}-03-10`, `${vorjahr}-04-10`, { number: "14", letter: "a" });
      await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: `${vorjahr}-07-01` }, today);
      expect(await zeilen(vorjahr)).toMatchObject({ zeile12: 1_000_00, zeile16: 0 });
    },
  );

  // Abschn. 19.7 Abs. 8 UStAE: Ein Storno folgt seinem Original. Ohne Leistungszeitraum ist der Leistungstag das Rechnungsdatum,
  // beim Storno also sein eigenes (nach dem Wechsel); maßgeblich ist das des Originals (vor dem Wechsel)
  it("Storno nach dem Wechsel zu einer Rechnung vor dem Wechsel ohne Leistungszeitraum zählt wie das Original", async () => {
    const { input, kunde } = await firma("SKR03", "ist", false, "steuerfrei");
    const draft = await invoices.createDraft(actor, {
      contactId: kunde,
      issueDate: `${year - 1}-12-15`,
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: 1_000_00, taxRate: 1900 }],
      taxTreatment: "regulaer",
      exemptionReason: "",
      taxDetails: { exemption: null, ancillary: null, foreignPlace: null, assetDisposal: false },
    });
    const original = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    await guard.saveCompany(actor, { ...input, kleinunternehmer: true }, today);
    const storno = await invoices.cancelInvoice(actor, original.id, today);
    expect(storno).toMatchObject({ kind: "storno", issueDate: today, serviceFrom: null, serviceTo: null });
    expect(await vorWechsel.rechnungenVorWechsel([storno.id, original.id], year)).toEqual(new Set([storno.id, original.id]));
  });
});
