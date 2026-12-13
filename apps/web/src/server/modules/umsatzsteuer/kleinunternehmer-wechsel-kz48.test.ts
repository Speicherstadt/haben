import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/*
 * Storno einer § 19-Rechnung beim Wechsel zur Regelbesteuerung mitten im Monat (Review #2851, #2014). Die Voranmeldung
 * liest den Stand am Ende ihres Zeitraums: Ein Monat mit dem Wechseltag darin ist regelbesteuert und meldet die
 * § 19-Umsätze seiner ersten Tage in Kz 48. Stand die Rechnung so in einer Voranmeldung, mindert ihr Storno Kz 48 wie
 * sonst, im selben Monat wie im Monat danach. Nur ohne Voranmeldung für den Zeitraum der Leistung bleibt das Storno aus
 * Kz 48, weil ein negativer Betrag dort kein Gegenstück hätte (Entscheidung in #2851).
 */
describe.skipIf(!testDatabaseUrl)("Storno einer § 19-Rechnung beim Wechsel mitten im Monat (Postgres, Review #2851)", () => {
  let sql: postgres.Sql;
  let company: typeof import("../stammdaten/company.ts");
  let guard: typeof import("../auswertungen/settings-guard.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let vat: typeof import("./index.ts");
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
  // Im Vorjahr, damit der Wechseltag nie in der Zukunft liegt
  const vorjahr = Number(today.slice(0, 4)) - 1;
  const actor = "test:ku-wechsel-kz48";

  beforeAll(async () => {
    sql = await setupTestDb();
    company = await import("../stammdaten/company.ts");
    guard = await import("../auswertungen/settings-guard.ts");
    contacts = await import("../stammdaten/contacts.ts");
    invoices = await import("../rechnungen/index.ts");
    vat = await import("./index.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate write_offs, allocations, cash_entries, journal_lines, journal_entries, invoice_lines, invoices,
      invoice_number_counters, contact_versions, contacts, vat_return_submissions, vat_returns, einrichtung, company, seals, audit_log,
      audit_chain cascade`;
  });

  /** Als Kleinunternehmer eine Rechnung nach § 19 über 1.500 € vom Tag `leistung`, danach „Regelbesteuerung ab“ `ab` */
  async function rechnungVorDemWechsel(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll", leistung: string, ab: string) {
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
      kleinunternehmer: true,
      kontenrahmen,
      versteuerung,
    });
    await guard.saveCompany(actor, input, today);
    const { id: contactId } = await contacts.createContact(actor, {
      kundennummer: "",
      name: "Musterkunde GmbH",
      strasse: "Beispielweg 2",
      plz: "93047",
      ort: "Regensburg",
      land: "DE",
      email: "kunde@example.com",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    });
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate: leistung,
      serviceFrom: null,
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Webdesign", quantity: 1000, unit: "Psch.", unitPrice: 1_500_00, taxRate: 0 }],
      taxTreatment: "kleinunternehmer",
      exemptionReason: "",
      taxDetails: { exemption: null, ancillary: null, foreignPlace: null, assetDisposal: false },
    });
    const final = await invoices.finalizeInvoice(actor, draft.id, kleinunternehmerStand);
    await guard.saveCompany(actor, { ...input, kleinunternehmer: false, regelbesteuerungAb: ab }, today);
    return final;
  }

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
  ] as const)("%s, %s: Rechnung und Storno im Monat des Wechsels heben sich in Kz 48 auf", async (kontenrahmen, versteuerung) => {
    const final = await rechnungVorDemWechsel(kontenrahmen, versteuerung, `${vorjahr}-04-05`, `${vorjahr}-04-15`);
    await invoices.cancelInvoice(actor, final.id, `${vorjahr}-04-20`);
    expect(await vat.computeVatFigures({ year: vorjahr, month: 4 })).toMatchObject({ kz81: 0, tax81: 0, kz48: 0 });
  });

  it("SKR04, ist: Storno im Monat danach mindert Kz 48, wenn die Rechnung im Monat des Wechsels gemeldet war", async () => {
    const final = await rechnungVorDemWechsel("SKR04", "ist", `${vorjahr}-03-10`, `${vorjahr}-03-15`);
    await invoices.cancelInvoice(actor, final.id, `${vorjahr}-04-20`);
    expect((await vat.computeVatFigures({ year: vorjahr, month: 3 })).kz48).toBe(1_500_00);
    expect((await vat.computeVatFigures({ year: vorjahr, month: 4 })).kz48).toBe(-1_500_00);
  });

  it("SKR03, ist, vierteljährlich: Wechsel mitten im Quartal, Storno im Quartal danach mindert Kz 48", async () => {
    const final = await rechnungVorDemWechsel("SKR03", "ist", `${vorjahr}-04-10`, `${vorjahr}-05-15`);
    await invoices.cancelInvoice(actor, final.id, `${vorjahr}-07-20`);
    expect((await vat.computeVatFigures({ year: vorjahr, month: 42 })).kz48).toBe(1_500_00);
    expect((await vat.computeVatFigures({ year: vorjahr, month: 43 })).kz48).toBe(-1_500_00);
  });

  it("SKR03, soll: Storno im Monat danach bleibt aus Kz 48, wenn der Monat der Leistung noch ohne Voranmeldung war", async () => {
    const final = await rechnungVorDemWechsel("SKR03", "soll", `${vorjahr}-03-10`, `${vorjahr}-04-01`);
    await invoices.cancelInvoice(actor, final.id, `${vorjahr}-04-20`);
    expect((await vat.computeVatFigures({ year: vorjahr, month: 4 })).kz48).toBe(0);
  });
});
