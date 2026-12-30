import type postgres from "postgres";
import { beforeEach, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { actor, umgebung, umsatz } from "../auswertungen/test-korrektur-ausbuchung.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";

/* Zahlung, Korrektur, Skonto und Schwelle bei Rechnungen im One-Stop-Shop (#3657) */
describe.skipIf(!testDatabaseUrl)("One-Stop-Shop: Zahlung, Korrektur und Schwelle (Postgres, #3657)", { timeout: 60_000 }, () => {
  const u = umgebung();
  let sql: postgres.Sql;
  let privat: string;

  beforeEach(async () => {
    sql = u.sql;
    await sql`update company set oss_seit = '2026-07-01', oss_ohne_schwelle = true`;
    const contacts = await import("../stammdaten/index.ts");
    const kunde = (land: string, plz: string, ort: string, kundennummer: string) =>
      contacts.createContact(actor, {
        kundennummer,
        name: "Leopold Beispiel",
        strasse: "Musterring 4",
        plz,
        ort,
        land,
        email: "l@example.com",
        ustId: "",
        iban: "",
        leitwegId: "",
        defaultFormat: null,
      });
    privat = (await kunde("AT", "1010", "Wien", "10003")).id;
  });

  const eingabe = (change: object = {}) => ({
    contactId: privat,
    issueDate: "2026-09-20",
    serviceFrom: "2026-09-20",
    serviceTo: "2026-09-20",
    paymentTermDays: 14,
    format: "zugferd" as const,
    note: "",
    taxTreatment: "oss_lieferung" as const,
    taxDetails: { exemption: null, ancillary: null, foreignPlace: { country: "AT", noForeignVat: false }, assetDisposal: false },
    lines: [
      { description: "Lampe", quantity: 1000, unit: "Stk." as const, unitPrice: 100_000, taxRate: 2000 },
      { description: "Buch", quantity: 1000, unit: "Stk." as const, unitPrice: 50_000, taxRate: 490 },
    ],
    ...change,
  });
  const entwurf = (change?: object) => u.invoices.createDraft(actor, eingabe(change) as never);
  const fest = async (change?: object) => u.invoices.finalizeInvoice(actor, (await entwurf(change)).id, kleinunternehmerStand);
  const zahle = async (invoiceId: string, amount: number, datum = "2026-10-01") =>
    u.bank.allocate(actor, { kind: "invoice", transactionId: await umsatz(u, amount, datum), invoiceId, amount });

  it.each([
    ["SKR03", "ist"],
    ["SKR04", "soll"],
    ["SKR04", "ist"],
    ["SKR03", "soll"],
  ] as const)("%s/%s: Teilzahlung, Teilkorrektur und Skonto bleiben im Abgleich ohne Abweichung", async (kr, versteuerung) => {
    await sql`update company set kontenrahmen = ${kr}, versteuerung = ${versteuerung}`;
    const r = await fest(); // 1.500,00 netto, 200,00 + 24,50 Steuer = 1.724,50
    expect(r).toMatchObject({ net: 150_000, tax: 22_450, gross: 172_450 });
    await zahle(r.id, 52_450);
    const k = await u.invoices.createDraft(
      actor,
      eingabe({ issueDate: "2026-10-05", lines: [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: -10_000, taxRate: 2000 }] }) as never,
      { kind: "korrektur", correctsId: r.id },
    );
    expect(await u.invoices.finalizeInvoice(actor, k.id, kleinunternehmerStand)).toMatchObject({ net: -10_000, tax: -2_000 });
    await u.bank.writeOff(actor, { invoiceId: r.id, kind: "skonto", date: "2026-10-06", amount: 3_000 });
    const { abgleichJahr, abweichungen, euerAbgleich } = await import("../auswertungen/abgleich.ts");
    expect(abweichungen((await euerAbgleich(2026)).zeilen)).toEqual([]);
    expect(abweichungen((await abgleichJahr(2026, "2026-12-30")).zeilen)).toEqual([]);
  });

  it("nennt in der EÜR je Monat das Entgelt ohne die ausländische Umsatzsteuer", async () => {
    const r = await fest();
    await zahle(r.id, r.gross);
    const { euerForYear } = u.reports;
    expect((await euerForYear(2026)).monthly.einnahmen[9]).toBe(150_000);
  });

  it("meldet die überschrittene Schwelle, wenn die Teilnahme mit Verzicht erst später im Jahr beginnt", async () => {
    await sql`update company set oss_seit = '2026-10-01'`;
    const { euSchwellenStand } = await import("./eu-schwelle.ts");
    const deutsch = eingabe({
      issueDate: "2026-05-10",
      serviceFrom: "2026-05-10",
      serviceTo: "2026-05-10",
      taxTreatment: "regulaer",
      taxDetails: {
        exemption: null,
        ancillary: null,
        foreignPlace: null,
        assetDisposal: false,
        euConsumer: { isPrivateCustomer: true, supplyKind: "electronic_or_distance" },
      },
      lines: [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: 1_050_000, taxRate: 1900 }],
    });
    const d = await u.invoices.createDraft(actor, deutsch as never);
    await u.invoices.finalizeInvoice(actor, d.id, kleinunternehmerStand, { euSchwelle: { vorjahr: 0, laufend: 0, rechnung: 1_050_000 } });
    const stand = await euSchwellenStand(2026);
    expect(stand.laufend.schwelle).toBe(1_050_000);
    expect(stand.stufe).toBe("ueberschritten");
  });

  it("sperrt Abschlagsrechnungen und Fremdwährung", async () => {
    const abschlag = await u.invoices.finalizeIssues((await entwurf({ variant: "abschlag", advanceType: "anzahlung" })).id);
    expect(abschlag).toEqual(expect.arrayContaining([expect.stringContaining("Abschlags- und Schlussrechnungen im One-Stop-Shop")]));
    const dollar = await u.invoices.finalizeIssues((await entwurf({ currency: "USD", exchangeRate: "1.1" })).id);
    expect(dollar).toEqual(expect.arrayContaining([expect.stringContaining("nur in Euro")]));
  });

  it("zählt Ware nach Österreich auch dann zur Schwelle, wenn die Anschrift des Kunden in Deutschland liegt", async () => {
    await fest({ contactId: u.contactId });
    const { euSchwellenStand } = await import("./eu-schwelle.ts");
    expect((await euSchwellenStand(2026)).laufend.schwelle).toBe(150_000);
  });

  it("nennt bei Ist-Versteuerung die unbezahlte Rechnung unter den Umsätzen der Voranmeldung", async () => {
    await sql`update company set versteuerung = 'ist'`;
    const r = await fest();
    const { computeVatFigures } = await import("../umsatzsteuer/vat-figures.ts");
    const { revenue } = await computeVatFigures({ year: 2026, month: 9 });
    expect(
      revenue
        .filter((q) => q.invoiceId === r.id)
        .map((q) => q.base)
        .sort(),
    ).toEqual([100_000, 50_000]);
  });

  it("schreibt eine Rechnung mit Kaution fest und storniert sie", async () => {
    const r = await fest({
      lines: [
        { description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: 100_000, taxRate: 2000 },
        { description: "Kaution", quantity: 1000, unit: "Stk.", unitPrice: 5_000, taxRate: 0, kaution: true },
      ],
    });
    expect(r).toMatchObject({ net: 100_000, tax: 20_000, gross: 125_000 });
    await u.invoices.cancelInvoice(actor, r.id, "2026-09-21");
    expect(await sql`select account from journal_lines group by account having sum(debit - credit) <> 0`).toEqual([]);
  });
});
