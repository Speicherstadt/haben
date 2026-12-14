import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";

/*
 * Eine Abrechnung über einen Zeitraum buchen (#3005, Weg a): Gebucht wird die Differenz aus Aufwand und Zahlungen, nicht die
 * Aufstellung der Kosten — sonst zählten die Abschläge doppelt. Die Positionen bleiben am Beleg (Kostenarten, Fläche,
 * Auswertung), tragen aber keine Buchung ihres eigenen Betrags. Trägt die Aufstellung einen Privatanteil, wird er als
 * Entnahme vom Aufwand getrennt: Gebucht wird weiter die Differenz, die Vorsteuer trägt nur der betriebliche Teil.
 * Geprüft wird gegen die Gegenrechnung: derselbe Betrag ohne Positionen ergibt dieselben Zeilen. Alle Beträge sind erfunden.
 */

vi.mock("./extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./extraction.ts")>();
  return { ...original, extractionAvailable: vi.fn(() => true), extractDocument: vi.fn() };
});

type Felder = import("./extraction.ts").ExtractedFields;

describe.skipIf(!testDatabaseUrl)("Abrechnung buchen: die Differenz, nicht die Aufstellung (Postgres, #3005)", () => {
  let documents: typeof import("./documents.ts");
  let extraction: typeof import("./extraction.ts");
  let schema: typeof import("./extraction-schema.ts");
  let cancellation: typeof import("./cancellation.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./documents.ts");
    extraction = await import("./extraction.ts");
    schema = await import("./extraction-schema.ts");
    cancellation = await import("./cancellation.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer, private_shares)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen}, false, '{}'::jsonb)`;
  }

  /** Lädt einen Beleg mit diesen ausgelesenen Feldern hoch; die Auslesung ist gemockt */
  async function hochladen(felder: Omit<Felder, "invoiceNumber" | "warnings">) {
    seq++;
    const fields: Felder = { ...felder, invoiceNumber: `R-${seq}`, warnings: [] };
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({
      extraction: { quelle: "test" } as unknown as import("./extraction.ts").Extraction,
      fields,
    });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 99, seq % 256, Math.floor(seq / 256)]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `beleg-${seq}.jpg` });
    return id;
  }

  /** Saldo je Konto der Buchungen des Belegs */
  async function salden(id: string) {
    const rows = await sql<{ account: string; saldo: number }[]>`select l.account, sum(l.debit - l.credit)::int as saldo
      from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = ${id}
      group by l.account order by l.account`;
    return rows.map((r) => [r.account, r.saldo]);
  }

  /** Bucht den Beleg, wie er ausgelesen wurde, und gibt die Salden zurück */
  async function buchen(id: string) {
    const geladen = (await documents.getDocument(id))!;
    expect(documents.bookingIssues(geladen.document, geladen.amounts, today(), geladen.positionen)).toEqual([]);
    await documents.bookDocument(actor, id);
    return salden(id);
  }

  /** Antwort des Modells: Kosten des Zeitraums 346,80 €, Zahlungen 380,00 €, Guthaben 33,20 € */
  const antwort: import("./extraction-schema.ts").Extraction = {
    lieferant: "Beispiel Wasserwerke",
    lieferantUstId: null,
    empfaenger: null,
    empfaengerUstId: null,
    rechnungsnummer: "WA-2026-4711",
    belegdatum: "2026-09-30",
    faelligAm: null,
    waehrung: "EUR",
    istGutschrift: false,
    betraege: [
      { steuersatz: "7", netto: "240.00", steuer: "16.80" },
      { steuersatz: "0", netto: "90.00", steuer: "0.00" },
    ],
    brutto: "33.20",
    positionen: [
      { beschreibung: "Wasser", steuersatz: "7", netto: "150.00" },
      { beschreibung: "Wasser Grundpreis", steuersatz: "7", netto: "90.00" },
      { beschreibung: "Abwasser", steuersatz: "0", netto: "90.00" },
    ],
    abrechnung: { aufwand: "346.80", zahlungen: ["380.00"], saldo: "33.20" },
    kategorie: "sonstiges",
    hinweis: null,
  };

  it("bucht die Differenz und lässt die Kostenpositionen als Aufstellung stehen", async () => {
    await firma();
    const ausgelesen = schema.toFields(antwort);
    const mit = await hochladen(ausgelesen);
    const geladen = (await documents.getDocument(mit))!;
    // Der Beleg trägt die Differenz, die Aufstellung der Kosten steht daneben
    expect(geladen.document.gross).toBe(-3_320);
    expect(geladen.document.abrechnung).toEqual({ aufwand: 34_680, zahlungen: [38_000], saldo: -3_320, kostensumme: 34_680, betrag: -3_320 });
    expect(geladen.positionen.map((p) => [p.description, p.net])).toEqual([
      ["Wasser", 15_000],
      ["Wasser Grundpreis", 9_000],
      ["Abwasser", 9_000],
    ]);
    // Gegenrechnung: derselbe Betrag ohne Positionen ergibt dieselben Zeilen
    const ohne = await hochladen({
      supplierName: ausgelesen.supplierName,
      supplierUstId: ausgelesen.supplierUstId,
      documentDate: ausgelesen.documentDate,
      dueDate: ausgelesen.dueDate,
      currency: "EUR",
      category: "sonstiges",
      amounts: ausgelesen.amounts,
    });
    expect(await buchen(mit)).toEqual(await buchen(ohne));
  }, 30_000);

  it("bucht die Differenz auch in SKR04 mit Soll-Versteuerung", async () => {
    await firma("SKR04", "soll");
    const ausgelesen = schema.toFields(antwort);
    const mit = await hochladen(ausgelesen);
    const ohne = await hochladen({
      supplierName: ausgelesen.supplierName,
      supplierUstId: ausgelesen.supplierUstId,
      documentDate: ausgelesen.documentDate,
      dueDate: ausgelesen.dueDate,
      currency: "EUR",
      category: "sonstiges",
      amounts: ausgelesen.amounts,
    });
    const saldenMit = await buchen(mit);
    // Gegenrechnung: dieselbe Differenz ohne Positionen ergibt dieselben Zeilen, jetzt auf SKR04
    expect(saldenMit).toEqual(await buchen(ohne));
    expect(saldenMit).toEqual([
      ["1401", -158],
      ["3300", 3_320],
      ["6300", -3_162],
    ]);
  }, 30_000);

  it("Storno und Neuerfassung behalten den Abrechnungsmerker und buchen die Differenz", async () => {
    await firma();
    const ausgelesen = schema.toFields(antwort);
    const id = await hochladen(ausgelesen);
    const saldenOriginal = await buchen(id);
    await cancellation.cancelDocument(actor, id, {}, "2026-10-05");
    const reentry = await cancellation.reenterDocument(actor, id);
    const kopie = (await documents.getDocument(reentry))!;
    expect(kopie.document.abrechnung).toEqual(schema.toFields(antwort).abrechnung);
    expect(kopie.document.gross).toBe(-3_320);
    // Die Neuerfassung bucht dieselbe Differenz wie der stornierte Beleg, nicht die Kostensumme
    expect(await buchen(reentry)).toEqual(saldenOriginal);
  }, 30_000);

  type Eingabe = Parameters<typeof documents.updateDocument>[2];
  type Merker = NonNullable<Eingabe["abrechnung"]>;

  /** Kostenposition der Aufstellung. Eine Abrechnung trägt in ihren Positionen keine Steuer: ihre Beträge sind die Differenz */
  const kostenposition = (net: number, taxRate: number) => ({
    category: "miete" as const,
    ownAccountId: null,
    taxRate,
    net,
    tax: null,
    description: "",
    parentId: null,
  });

  /** Privatanteil nach Fläche unter einer Kostenposition: `business` von `total` Teilen betrieblich, der Rest privat */
  const entnahme = (net: number, taxRate: number, parentId: number, business: number, total: number) => ({
    category: "privatentnahme" as const,
    ownAccountId: null,
    taxRate,
    net,
    tax: null,
    description: "",
    parentId,
    allocation: { kind: "area" as const, business, total },
  });

  /** Ein Beleg, wie ihn die Maske schickt: Beträge je Satz, die Aufstellung als Positionen, dazu der Merker einer Abrechnung */
  async function beleg(felder: { positions?: Eingabe["positions"]; amounts?: Eingabe["amounts"]; category?: Eingabe["category"]; abrechnung?: Merker }) {
    const id = await hochladen({
      supplierName: "Beispiel Hausverwaltung",
      supplierUstId: "",
      documentDate: "2026-11-04",
      dueDate: null,
      currency: "EUR",
      category: "miete",
      amounts: [{ taxRate: 1900, net: 100, tax: 19 }],
    });
    await documents.updateDocument(actor, id, {
      supplierName: "Beispiel Hausverwaltung",
      supplierUstId: "",
      invoiceNumber: `AW-${seq}`,
      documentDate: "2026-11-04",
      dueDate: null,
      category: felder.category ?? null,
      ownAccountId: null,
      payment: "bank",
      note: "",
      privateShare: 0,
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      positions: felder.positions ?? [],
      amounts: felder.amounts ?? [],
      statedGross: null,
      ...(felder.abrechnung ? { abrechnung: felder.abrechnung } : {}),
    } as Eingabe);
    return id;
  }

  /** Die Betragszeilen des Belegs, wie sie in `document_amounts` stehen */
  const betragszeilen = async (id: string) =>
    (
      await sql<{ tax_rate: number; net: string; tax: string }[]>`
      select tax_rate, net, tax from document_amounts where document_id = ${id} order by tax_rate desc`
    ).map((a) => ({ taxRate: a.tax_rate, net: Number(a.net), tax: Number(a.tax) }));

  /** Salden aller Konten im Journal */
  const saldenAlle = async () =>
    (
      await sql<{ account: string; saldo: number }[]>`select l.account, sum(l.debit - l.credit)::int as saldo
      from journal_lines l group by l.account having sum(l.debit - l.credit) <> 0 order by l.account`
    ).map((r) => [r.account, r.saldo]);

  it("bucht eine Abrechnung ohne Privatanteil: keine Entnahme, der Aufwand endet bei der Kostensumme", async () => {
    await firma();
    // Die Vorauszahlungen des Zeitraums sind schon Aufwand: ein Abschlag über 1.531,53 € (1.287,00 € und 244,53 € zu 19 %)
    const abschlag = await beleg({ category: "miete", amounts: [{ taxRate: 1900, net: 128_700, tax: 24_453 }] });
    await documents.bookDocument(actor, abschlag);
    // Die Abrechnung: 13 Kostenpositionen zu 19 %, je 25,00 € netto, keine privat; Kostensumme 386,75 €, Guthaben 1.144,78 €
    const positionen = Array.from({ length: 13 }, () => kostenposition(2_500, 1900));
    const id = await beleg({
      positions: positionen,
      abrechnung: { aufwand: 38_675, zahlungen: [153_153], saldo: 114_478, kostensumme: 38_675, betrag: -114_478 },
    });
    const geladen = (await documents.getDocument(id))!;
    // Der Betrag bleibt die Differenz: die Kostensumme von 386,75 € minus die Vorauszahlungen von 1.531,53 €
    expect(geladen.document.gross).toBe(-114_478);
    expect(geladen.positionen.map((p) => [p.category, p.net])).toEqual(Array.from({ length: 13 }, () => ["miete", 2_500]));
    expect(documents.bookingIssues(geladen.document, geladen.amounts, today(), geladen.positionen)).toEqual([]);
    await documents.bookDocument(actor, id);
    // Keine Entnahme: keine Zeile auf 1800; Aufwand 962,00 € und Vorsteuer 182,78 € zurück
    expect(await salden(id)).toEqual([
      ["1576", -18_278],
      ["1600", 114_478],
      ["4210", -96_200],
    ]);
    // Zusammen mit dem Abschlag endet der Aufwand bei der ganzen Kostensumme: 325,00 € netto, 61,75 € Vorsteuer
    expect(await saldenAlle()).toEqual([
      ["1576", 6_175],
      ["1600", -38_675],
      ["4210", 32_500],
    ]);
  }, 30_000);

  it("bucht eine Abrechnung mit Privatanteil: die Differenz, den Aufwand um die Entnahme getrennt, die Vorsteuer nur betrieblich", async () => {
    await firma();
    // Die Vorauszahlungen des Zeitraums sind schon Aufwand: ein Abschlag über 1.531,53 € (1.287,00 € und 244,53 € zu 19 %)
    const abschlag = await beleg({ category: "miete", amounts: [{ taxRate: 1900, net: 128_700, tax: 24_453 }] });
    await documents.bookDocument(actor, abschlag);
    // Die Abrechnung: 13 Kostenpositionen zu 19 %, je 100,00 € brutto, davon 75 % privat; Zahlungen 1.531,53 €, Nachzahlung 15,47 €
    const positionen = Array.from({ length: 13 }, (_, i) => [kostenposition(2_500, 1900), entnahme(7_500, 1900, 2 * i + 1, 1, 4)]).flat();
    const id = await beleg({
      positions: positionen,
      abrechnung: { aufwand: 154_700, zahlungen: [153_153], saldo: 1_547, kostensumme: 154_700, betrag: 1_547 },
    });
    const geladen = (await documents.getDocument(id))!;
    // Der Betrag bleibt die Differenz, die Aufstellung steht unverändert daneben
    expect(geladen.document.gross).toBe(1_547);
    expect(geladen.positionen.map((p) => [p.category, p.net, p.parentId ?? null])).toEqual(positionen.map((p) => [p.category, p.net, p.parentId ?? null]));
    expect(await betragszeilen(id)).toEqual([{ taxRate: 1900, net: 1_300, tax: 247 }]);
    // Nichts hält das Buchen auf
    expect(documents.bookingIssues(geladen.document, geladen.amounts, today(), geladen.positionen)).toEqual([]);
    await documents.bookDocument(actor, id);
    // Aufwand 962,00 € zurück, Entnahme 1.160,25 € (975,00 € und 185,25 € zu 19 %), Vorsteuer 182,78 € zurück
    expect(await salden(id)).toEqual([
      ["1576", -18_278],
      ["1600", -1_547],
      ["1800", 116_025],
      ["4210", -96_200],
    ]);
    // Zusammen mit dem Abschlag endet der Aufwand beim betrieblichen Anteil der Kostensumme: 325,00 € netto, 61,75 € Vorsteuer
    expect(await saldenAlle()).toEqual([
      ["1576", 6_175],
      ["1600", -154_700],
      ["1800", 116_025],
      ["4210", 32_500],
    ]);
  }, 30_000);

  it("hält eine Abrechnung mit Privatanteil in der GmbH an", async () => {
    await firma();
    await sql`update company set rechtsform = 'gmbh' where id = 1`;
    // Aufwand 119,00 € brutto zu 19 %, davon 40 % privat; Zahlungen 100,00 €, Nachzahlung 19,00 €
    const id = await beleg({
      positions: [kostenposition(6_000, 1900), entnahme(4_000, 1900, 1, 6, 10)],
      abrechnung: { aufwand: 11_900, zahlungen: [10_000], saldo: 1_900, kostensumme: 11_900, betrag: 1_900 },
    });
    // In der GmbH ist privat Genutztes Arbeitslohn oder verdeckte Gewinnausschüttung, keine Entnahme
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Einen Privatanteil gibt es nur im Einzelunternehmen/);
    expect(await salden(id)).toEqual([]);
  }, 30_000);

  it("bucht eine Betragszeile je Steuersatz und zieht den Privatanteil je Satz ab", async () => {
    await firma();
    // Aufwand 419,00 €: 100,00 € netto zu 19 % und 300,00 € netto zu 0 %; Zahlungen 219,00 €, Nachzahlung 200,00 €
    const positionen = [kostenposition(6_000, 1900), entnahme(4_000, 1900, 1, 6, 10), kostenposition(24_000, 0), entnahme(6_000, 0, 3, 8, 10)];
    const id = await beleg({
      positions: positionen,
      abrechnung: { aufwand: 41_900, zahlungen: [21_900], saldo: 20_000, kostensumme: 41_900, betrag: 20_000 },
    });
    const geladen = (await documents.getDocument(id))!;
    expect(documents.bookingIssues(geladen.document, geladen.amounts, today(), geladen.positionen)).toEqual([]);
    expect(await betragszeilen(id)).toEqual([
      { taxRate: 1900, net: 4_773, tax: 907 },
      { taxRate: 0, net: 14_320, tax: 0 },
    ]);
    await documents.bookDocument(actor, id);
    // 19 %: 47,73 € minus 40,00 € Aufwand, 9,07 € minus 7,60 € Vorsteuer; 0 %: 143,20 € minus 60,00 €
    expect(await salden(id)).toEqual([
      ["1576", 147],
      ["1600", -20_000],
      ["1800", 10_760],
      ["4210", 9_093],
    ]);
  }, 30_000);
});
