import { type Kontenrahmen, kz83WieGebucht, periodKey, type Versteuerung, type VatPeriod } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { paarweise } from "../../test-kombinationen.ts";
import { kleinunternehmerStand } from "../auswertungen/test-umsatz-stand.ts";
import { mitKontierung } from "../belege/test-kontierung.ts";

/*
 * Rückfrage vor einer Buchung, die eine abgegebene Voranmeldung ändert (#4413): SKR03 und SKR04, Ist und Soll, Monat und Quartal,
 * gesendet und vermerkt. Jeder Fall prüft, dass ohne Bestätigung nichts gebucht ist und die genannte Wirkung danach in den
 * Kennzahlen ankommt.
 */

type Zahlung = [datum: string, zweck: string, betrag: string];
function dkbCsv(zeilen: Zahlung[]) {
  const kopf = `"Girokonto";"DE12 1203 0000 1234 5678 90"\n""\n"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"`;
  const text = zeilen.map(([d, zweck, betrag]) => `"${d}";"${d}";"Gebucht";"Erika Beispiel";"Testfirma";"${zweck}";"Eingang";"";"${betrag}";"";"";""`);
  return { bytes: new TextEncoder().encode(`${[kopf, ...text].join("\n")}\n`), filename: `${crypto.randomUUID()}.csv` };
}

const OKTOBER = { year: 2026, month: 10 };
const NOVEMBER = { year: 2026, month: 11 };
const QUARTAL_4 = { year: 2026, month: 44 };

const FAELLE = paarweise(
  (["SKR03", "SKR04"] as const).flatMap((kontenrahmen) =>
    (["ist", "soll"] as const).flatMap((versteuerung) => [OKTOBER, QUARTAL_4].map((zeitraum) => ({ kontenrahmen, versteuerung, zeitraum }))),
  ),
);

describe.skipIf(!testDatabaseUrl)("Rückfrage vor einer Buchung in eine abgegebene Voranmeldung (Postgres)", () => {
  let vat: typeof import("./index.ts");
  let vermerk: typeof import("./vermerk.ts");
  let bank: typeof import("../bank/index.ts");
  let invoices: typeof import("../rechnungen/index.ts");
  let contacts: typeof import("../stammdaten/contacts.ts");
  let documents: typeof import("../belege/index.ts");
  let sql: postgres.Sql;
  const actor = "voranmeldung-frage-test";

  beforeAll(async () => {
    sql = await setupTestDb();
    vat = await import("./index.ts");
    vermerk = await import("./vermerk.ts");
    bank = await import("../bank/index.ts");
    invoices = await import("../rechnungen/index.ts");
    contacts = await import("../stammdaten/contacts.ts");
    documents = await import("../belege/index.ts");
  }, 60_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: Kontenrahmen, versteuerung: Versteuerung, kleinunternehmer = false) {
    await leeren(sql)`truncate vat_return_filings, vat_return_submissions, vat_returns, allocations, bank_transactions, bank_imports, bank_accounts,
      journal_lines, journal_entries, document_amounts, documents, invoice_lines, invoice_taxes, invoices, invoice_number_counters, contact_versions,
      contacts, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, telefon, steuernummer, ust_id, bundesland, iban, versteuerung, kontenrahmen, kleinunternehmer)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '+49 941 1', '198/113/10010', 'DE123456789', 'BY',
              'DE89370400440532013000', ${versteuerung}, ${kontenrahmen}, ${kleinunternehmer})`;
  }

  /** Eine über ELSTER gesendete Voranmeldung ohne Werte */
  const gesendet = ({ year, month }: VatPeriod) =>
    sql`insert into vat_returns (year, month, status, source, sent_at, locked_at) values (${year}, ${month}, 'sent', 'manuell', now(), now())`;

  let nummer = 0;
  async function beleg(datum: string, weitere: Partial<Parameters<typeof mitKontierung>[0]> = {}) {
    nummer += 1;
    const { id } = await documents.uploadDocument(actor, { bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, nummer >> 8, nummer % 256]), filename: "b.jpg" });
    await documents.updateDocument(
      actor,
      id,
      mitKontierung({
        supplierName: "Muster Hosting GmbH",
        supplierUstId: "",
        invoiceNumber: `R${nummer}`,
        documentDate: datum,
        dueDate: null,
        category: "edv",
        payment: "bank",
        note: "",
        amounts: [{ taxRate: 1900, net: 10_000, tax: 1_900 }],
        ...weitere,
      }),
    );
    return id;
  }

  async function umsatz(datum: string, betrag = "119,00", zweck = crypto.randomUUID() as string) {
    await bank.importStatement(actor, dkbCsv([[datum, zweck, betrag]]), null);
    const [tx] = await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${zweck}`;
    return tx!.id;
  }

  async function rechnung(felder: Record<string, unknown> = {}) {
    const { id: contactId } = await contacts.createContact(actor, {
      name: "Erika Beispiel",
      strasse: "Ring 1",
      plz: "20457",
      ort: "Hamburg",
      land: "DE",
      email: "erika@example.com",
      ustId: "",
      iban: "",
      leitwegId: "",
      defaultFormat: null,
    } as never);
    const draft = await invoices.createDraft(actor, {
      contactId,
      issueDate: "2026-10-05",
      serviceFrom: "2026-10-01",
      serviceTo: null,
      paymentTermDays: 14,
      format: "zugferd",
      note: "",
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: 10_000, taxRate: 1900 }],
      ...felder,
    } as never);
    return draft.id;
  }

  const buchungen = async () => (await sql<{ n: number }[]>`select count(*)::int as n from journal_entries`)[0]!.n;
  const festschreiben = (id: string) => () => invoices.finalizeInvoice(actor, id, kleinunternehmerStand);
  const erloes = (transactionId: string, amount = 11_900) => ({
    kind: "kategorie" as const,
    transactionId,
    amount,
    kategorie: { kategorie: "erloese" as const, steuersatz: 1900 as const },
  });

  /**
   * Bucht erst ohne, dann mit Bestätigung: Beim ersten Mal bleibt das Journal, wie es war. Danach hat sich jede genannte
   * Voranmeldung um genau die genannte Steuer geändert.
   */
  async function rueckfrage(buche: () => Promise<unknown>) {
    const vorher = await buchungen();
    const frage = (await vat.mitVoranmeldungFrage(undefined, buche)) as Awaited<ReturnType<typeof vat.mitVoranmeldungFrage<never>>>;
    expect(frage).toMatchObject({ status: "voranmeldung" });
    expect(await buchungen()).toBe(vorher);
    const { betroffen } = frage;
    const zahllast = async () => Promise.all(betroffen.map(async (p) => kz83WieGebucht(await vat.computeVatFigures(p))));
    const alt = await zahllast();
    expect(await vat.mitVoranmeldungFrage(betroffen.map(periodKey), buche)).not.toMatchObject({ status: "voranmeldung" });
    expect(await buchungen()).toBeGreaterThan(vorher);
    const neu = await zahllast();
    expect(neu.map((kz83, i) => kz83 - alt[i]!)).toEqual(betroffen.map((b) => b.umsatzsteuer - b.vorsteuer));
    return betroffen;
  }

  /** Bucht ohne Bestätigung und erwartet, dass nichts fragt */
  async function ohneFrage(buche: () => Promise<unknown>) {
    const vorher = await buchungen();
    expect(await vat.mitVoranmeldungFrage(undefined, buche)).not.toMatchObject({ status: "voranmeldung" });
    expect(await buchungen()).toBeGreaterThan(vorher);
  }

  it.each(FAELLE)("$kontenrahmen, $versteuerung, Zeitraum $zeitraum.month: Beleg, direkte Einnahme und Rechnung fragen", async (fall) => {
    const { kontenrahmen, versteuerung, zeitraum } = fall;
    await firma(kontenrahmen, versteuerung);
    await gesendet(zeitraum);

    const belegId = await beleg("2026-10-12");
    expect(await rueckfrage(() => documents.bookDocument(actor, belegId))).toEqual([{ ...zeitraum, umsatzsteuer: 0, vorsteuer: 1_900 }]);

    const direkt = erloes(await umsatz("14.10.26"));
    expect(await rueckfrage(() => bank.allocate(actor, direkt))).toEqual([{ ...zeitraum, umsatzsteuer: 1_900, vorsteuer: 0 }]);

    const id = await rechnung();
    const wirkung = [{ ...zeitraum, umsatzsteuer: 1_900, vorsteuer: 0 }];
    if (versteuerung === "soll") {
      expect(await rueckfrage(festschreiben(id))).toEqual(wirkung);
      return;
    }
    // Bei Ist entsteht die Steuer mit der Zahlung (§ 13 Abs. 1 Nr. 1 Buchst. b UStG)
    await ohneFrage(festschreiben(id));
    const transactionId = await umsatz("20.10.26");
    expect(await rueckfrage(() => bank.allocate(actor, { kind: "invoice", transactionId, invoiceId: id, amount: 11_900 }))).toEqual(wirkung);
  });

  it("fragt auch nach einer außerhalb von Haben abgegebenen, vermerkten Voranmeldung", async () => {
    await firma("SKR03", "soll");
    const entwurf = await vat.saveDraft(actor, OKTOBER, { mode: "manuell", kz81: 0, kz86: 0, kz66: 0, reason: "Nullmeldung laut Protokoll" });
    await vermerk.vermerkeAbgabe(
      actor,
      entwurf.id,
      { filedOn: "2026-11-09", transferTicket: "et4413vermerk001", kz83: 0, file: { bytes: new TextEncoder().encode("%PDF-1.4\n%%EOF\n"), filename: "p.pdf" } },
      "2026-11-09",
    );
    const id = await beleg("2026-10-12");
    expect(await rueckfrage(() => documents.bookDocument(actor, id))).toEqual([{ ...OKTOBER, umsatzsteuer: 0, vorsteuer: 1_900 }]);
  });

  it("fragt nicht ohne Wirkung auf die Kennzahlen, im offenen Zeitraum und beim Entwurf einer Voranmeldung", async () => {
    await firma("SKR03", "soll");
    await gesendet(OKTOBER);
    await vat.saveDraft(actor, NOVEMBER, { mode: "manuell", kz81: 0, kz86: 0, kz66: 0, reason: "Noch nicht abgegeben" });
    const ohneSteuer = await beleg("2026-10-12", { category: "versicherung", amounts: [{ taxRate: 0, net: 10_000, tax: 0 }] });
    await ohneFrage(() => documents.bookDocument(actor, ohneSteuer));
    const november = await beleg("2026-11-12");
    await ohneFrage(() => documents.bookDocument(actor, november));
  });

  it("§ 13b mit vollem Vorsteuerabzug: Die Steuer bleibt gleich, gefragt wird trotzdem, weil Kz 46, 47 und 67 fehlen", async () => {
    await firma("SKR04", "soll");
    await gesendet(OKTOBER);
    const id = await beleg("2026-10-12", { reverseCharge: "eu", amounts: [{ taxRate: 1900, net: 10_000, tax: 0 }] });
    expect(await rueckfrage(() => documents.bookDocument(actor, id))).toEqual([{ ...OKTOBER, umsatzsteuer: 0, vorsteuer: 0 }]);
  });

  it.each([
    ["SKR03", "ist", false],
    ["SKR04", "soll", false],
    ["SKR04", "ist", true],
  ] as const)("%s, %s, Kleinunternehmer %s: steuerfreie Rechnung zählt im Monat der Leistung (Kz 48)", async (kontenrahmen, versteuerung, ku) => {
    await firma(kontenrahmen, versteuerung, ku);
    await gesendet(OKTOBER);
    const steuerfrei = {
      issueDate: "2026-11-03",
      serviceFrom: "2026-10-01",
      serviceTo: "2026-10-31",
      ...(ku ? { taxTreatment: "kleinunternehmer" } : { taxTreatment: "steuerfrei", exemptionReason: "Steuerfrei nach § 4 Nr. 14 UStG" }),
      lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: 10_000, taxRate: 0 }],
    };
    const im = await rechnung(steuerfrei);
    expect(await rueckfrage(festschreiben(im))).toEqual([{ ...OKTOBER, umsatzsteuer: 0, vorsteuer: 0 }]);
    expect((await vat.computeVatFigures(OKTOBER)).kz48).toBe(10_000);
    // Leistung im offenen November, nur die Rechnung davor trägt schon einen Umsatz im Oktober
    const danach = await rechnung({ ...steuerfrei, serviceFrom: "2026-11-02", serviceTo: null });
    await ohneFrage(festschreiben(danach));
  });

  it("Kleinunternehmer: Eine direkt gebuchte Einnahme ändert Kz 48 und fragt", async () => {
    await firma("SKR03", "ist", true);
    await gesendet(OKTOBER);
    const direkt = { ...erloes(await umsatz("14.10.26")), kategorie: { kategorie: "erloese" as const, steuersatz: 0 as const } };
    expect(await rueckfrage(() => bank.allocate(actor, direkt))).toEqual([{ ...OKTOBER, umsatzsteuer: 0, vorsteuer: 0 }]);
    expect((await vat.computeVatFigures(OKTOBER)).kz48).toBe(11_900);
  });

  it.each([
    ["SKR03", "ist", false],
    ["SKR04", "soll", false],
    ["SKR04", "ist", true],
  ] as const)(
    "%s, %s, Kleinunternehmer %s: Skonto auf eine steuerfreie Rechnung mindert Kz 48 und fragt, die Zahlung allein nicht",
    async (rahmen, art, ku) => {
      await firma(rahmen, art, ku);
      const steuerfrei = {
        issueDate: "2026-09-30",
        serviceFrom: "2026-09-01",
        ...(ku ? { taxTreatment: "kleinunternehmer" } : { taxTreatment: "steuerfrei", exemptionReason: "Steuerfrei nach § 4 Nr. 14 UStG" }),
        lines: [{ description: "Leistung", quantity: 1000, unit: "Psch.", unitPrice: 10_000, taxRate: 0 }],
      };
      const [ganz, mitSkonto] = [await rechnung(steuerfrei), await rechnung(steuerfrei)];
      for (const id of [ganz, mitSkonto]) await festschreiben(id)();
      await gesendet(OKTOBER);
      const voll = { kind: "invoice" as const, transactionId: await umsatz("13.10.26", "100,00"), invoiceId: ganz, amount: 10_000 };
      await ohneFrage(() => bank.allocate(actor, voll));
      const transactionId = await umsatz("14.10.26", "98,00");
      const mitRest = () => bank.allocateWithRest(actor, { transactionId, target: { kind: "invoice", invoiceId: mitSkonto }, rest: "skonto" });
      expect(await rueckfrage(mitRest)).toEqual([{ ...OKTOBER, umsatzsteuer: 0, vorsteuer: 0 }]);
      expect((await vat.computeVatFigures(OKTOBER)).kz48).toBe(-200);
    },
  );

  it("mehrere Buchungen auf einmal: eine Rückfrage mit allen Zeiträumen, bestätigt gilt nur, was dasteht", async () => {
    await firma("SKR03", "soll");
    const zahlungen: Zahlung[] = [
      ["01.12.26", "Reparatur eins", "119,00"],
      ["02.12.26", "Reparatur zwei", "119,00"],
      ["12.10.26", "Reparatur drei", "119,00"],
      ["13.10.26", "Reparatur vier", "119,00"],
      ["12.11.26", "Reparatur fünf", "119,00"],
    ];
    await bank.importStatement(actor, dkbCsv(zahlungen), null);
    const [eins, zwei, ...rest] = await Promise.all(
      zahlungen.map(async ([, zweck]) => (await sql<{ id: string }[]>`select id from bank_transactions where purpose = ${zweck}`)[0]!.id),
    );
    for (const id of [eins!, zwei!]) await bank.allocate(actor, erloes(id));
    await gesendet(OKTOBER);
    await gesendet(NOVEMBER);

    const bestaetige = () => bank.bestaetigeVorschlaege(actor, rest);
    const vorher = await buchungen();
    const alle = [
      { ...OKTOBER, umsatzsteuer: 3_800, vorsteuer: 0 },
      { ...NOVEMBER, umsatzsteuer: 1_900, vorsteuer: 0 },
    ];
    // Nur der Oktober ist bestätigt: Die Frage kommt noch einmal, mit beiden, und nichts ist gebucht
    expect(await vat.mitVoranmeldungFrage(["2026-10"], bestaetige)).toEqual({ status: "voranmeldung", betroffen: alle });
    expect(await buchungen()).toBe(vorher);
    expect(await rueckfrage(bestaetige)).toEqual(alle);
  });

  it("gemeinsame Freigabe: Entwürfe im abgegebenen Zeitraum bleiben mit der Rückfrage liegen, die übrigen gehen durch", async () => {
    await firma("SKR03", "soll");
    await gesendet(OKTOBER);
    const lauf = { quelle: "abo", datum: "2026-11-01" };
    const entwurf = async (externalId: string, serviceFrom: string) => {
      const vorlage = await rechnung();
      const [row] = await sql<{ contact_id: string }[]>`select contact_id from invoices where id = ${vorlage}`;
      const input = invoices.draftSchema.parse({
        contactId: row!.contact_id,
        issueDate: lauf.datum,
        serviceFrom,
        serviceTo: null,
        paymentTermDays: 14,
        format: "zugferd",
        note: "",
        lines: [{ description: "Abo", quantity: 1000, unit: "Stk.", unitPrice: 10_000, taxRate: 1900 }],
      });
      return (await invoices.createDraftForReference(actor, input, { externalSource: lauf.quelle, externalId })).invoice.id;
    };
    const ids = [await entwurf("alt", "2026-10-15"), await entwurf("neu", "2026-11-01")];
    const staende = (await invoices.pruefeFreigabe(ids, lauf, kleinunternehmerStand)).map(({ id, version }) => ({ id, version }));
    const optionen = { ...lauf, senden: false, umsatzStand: kleinunternehmerStand };
    const [alt, neu] = await vat.mitVoranmeldungPruefung(undefined, () => invoices.gibEntwuerfeFrei(actor, staende, optionen));
    expect(alt).toMatchObject({ nummer: null, voranmeldungen: [{ ...OKTOBER, umsatzsteuer: 1_900, vorsteuer: 0 }] });
    expect(alt!.fehler).toContain("Oktober 2026");
    expect(neu).toMatchObject({ fehler: null });
    const [bestaetigt] = await vat.mitVoranmeldungPruefung(["2026-10"], () => invoices.gibEntwuerfeFrei(actor, staende.slice(0, 1), optionen));
    expect(bestaetigt).toMatchObject({ id: ids[0], fehler: null });
    expect(bestaetigt!.voranmeldungen).toBeUndefined();
  });
});
