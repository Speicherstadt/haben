import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { extractionSchema, toFields, type Extraction } from "./extraction-schema.ts";

/*
 * #2485, Rückfall auf den Belegkopf: Auch eine als Rechnung gelesene Rechnung kann eine Gutschriftzeile führen.
 *
 * Beleg aus dem Review: 200,00 € Leistung ohne Umsatzsteuer, daneben eine Vorsteuerberichtigung aus einer Gutschrift zu
 * 19 % (−100,00 € netto, −19,00 € Steuer), Gesamt +81,00 €. Das Modell erkennt weder das gedruckte Minus der
 * Gutschriftzeile noch den Gesamtbetrag, lässt `vorzeichen` an der 19-%-Zeile weg, und der Kopf wird als Rechnung
 * gelesen. Bisher galt für die Zeile ohne Feld der Belegkopf: Sie wurde plus gebucht, die Vorsteuer stand mit +19,00 €
 * statt −19,00 € im Journal und in Kz 66, und keine Warnung sagte es — die Summen- und die Richtungsprüfung schweigen,
 * weil die Summe zur Richtung des Kopfes passt. Der Rückfallhinweis hing an `istGutschrift`.
 *
 * Seit dieser Fassung warnt Haben auch auf einer Rechnung, wenn Betragszeilen ohne `vorzeichen` kommen und es keine
 * belastbare Gegenprobe gibt (kein Gesamtbetrag). Liegt der Gesamtbetrag vor und passt die Summe dazu, trägt jede Zeile
 * ihr Vorzeichen richtig, und der Hinweis schwieg — sonst wäre die reine Rechnung der Fehlalarm.
 */

/** Die KI wird nicht aufgerufen; die Auslesung liefert feste Werte. */
vi.mock("./extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./extraction.ts")>();
  return { ...original, extractionAvailable: vi.fn(() => true), extractDocument: vi.fn() };
});

/** Der Beleg aus dem Review, wie das Modell ihn zurückgibt: kein Gesamtbetrag, an der 19-%-Zeile kein Vorzeichen. */
const rechnungMitGutschriftzeile: Extraction = {
  lieferant: "Musterlieferant GmbH",
  lieferantUstId: "",
  lieferantIban: null,
  lieferantIbanFundstelle: null,
  empfaenger: null,
  empfaengerUstId: null,
  rechnungsnummer: "R-2485",
  belegdatum: "2026-11-21",
  leistungVon: null,
  leistungBis: null,
  faelligAm: null,
  waehrung: "EUR",
  istGutschrift: false,
  brutto: null,
  betraege: [
    { steuersatz: "0", netto: "200.00", steuer: "0.00", vorzeichen: "plus" },
    { steuersatz: "19", netto: "100.00", steuer: "19.00" },
  ],
  positionen: [
    { beschreibung: "Leistung ohne Steuer", steuersatz: "0", netto: "200.00" },
    { beschreibung: "Gutschrift aus Vorjahr", steuersatz: "19", netto: "100.00" },
  ],
  kategorie: "telefon",
  reverseCharge: null,
  hinweis: null,
  keinBeleg: false,
};

describe("Rückfallhinweis auf einer Rechnung (#2485)", () => {
  const rueckfall = (fields: ReturnType<typeof toFields>) => fields.warnings.filter((w) => w.startsWith("Vorzeichen der Zeilen fehlt"));

  it("warnt, wenn eine Rechnung ohne Gesamtbetrag Zeilen ohne vorzeichen liefert", () => {
    // Ohne Gesamtbetrag gibt es keine Gegenprobe: Die 19-%-Zeile könnte eine Gutschriftzeile sein, deren gedrucktes
    // Minus das Modell nicht gelesen hat. Sie folgt dann dem Kopf und wird plus gebucht, die Vorsteuer kippt.
    const fields = toFields(rechnungMitGutschriftzeile);
    expect(rueckfall(fields)).toEqual([
      "Vorzeichen der Zeilen fehlt: 1 von 2 Beträgen folgen der Richtung des Belegs. Steht eine Gutschriftzeile auf einer Rechnung, kann die Vorsteuer kippen — bitte am Beleg prüfen",
    ]);
    // Genau der Fehler, den der Hinweis sichtbar macht: die Gutschriftzeile wird zur Vorsteuer statt zur Berichtigung.
    expect(fields.amounts.find((a) => a.taxRate === 1900)).toEqual({ taxRate: 1900, net: 10_000, tax: 1900 });
  });

  it("schweigt bei einer reinen Rechnung, deren Zeilen zum Gesamtbetrag passen", () => {
    // Der Fehlalarm aus der ersten Fassung: Eine Rechnung trägt alle Zeilen mit Plus, und die Summe ergibt den
    // gedruckten Gesamtbetrag. Dann stimmt jede Zeile, und ein Hinweis wäre nur Lärm.
    const rechnung: Extraction = {
      ...rechnungMitGutschriftzeile,
      betraege: [
        { steuersatz: "0", netto: "50.00", steuer: "0.00" },
        { steuersatz: "19", netto: "200.00", steuer: "38.00" },
      ],
      brutto: "288.00",
      positionen: null,
    };
    const fields = toFields(rechnung);
    expect(rueckfall(fields)).toEqual([]);
    expect(fields.warnings).toEqual([]);
  });

  it("warnt bei einer reinen Rechnung ohne Gesamtbetrag, weil die Gegenprobe fehlt", () => {
    // Dieselbe Rechnung ohne Gesamtbetrag: Die Zeilen tragen zwar alle plus, aber niemand kann das nachrechnen. Der
    // Hinweis ist hier bewusst da; er sagt, was passiert, und der Nutzer sieht am Beleg nach.
    const fields = toFields({
      ...rechnungMitGutschriftzeile,
      betraege: [
        { steuersatz: "0", netto: "50.00", steuer: "0.00" },
        { steuersatz: "19", netto: "200.00", steuer: "38.00" },
      ],
      positionen: null,
    });
    expect(rueckfall(fields)).toEqual([
      "Vorzeichen der Zeilen fehlt: alle Beträge folgen der Richtung des Belegs. Steht eine Gutschriftzeile auf einer Rechnung, kann die Vorsteuer kippen — bitte am Beleg prüfen",
    ]);
  });

  it("warnt, wenn die Zeilensumme nicht zum gedruckten Gesamtbetrag passt", () => {
    // Derselbe Fehler wie oben, aber mit lesbarem Kopf: 200,00 € Gesamt, die Zeilen ergeben 288,00 €. Dass ein
    // Gesamtbetrag lesbar ist, sagt nichts über die Vorzeichen; erst die Gegenprobe zeigt, dass eine Zeile gegen den
    // Beleg läuft — und genau das kann der fehlende Eintrag `vorzeichen` verursacht haben.
    const fields = toFields({
      ...rechnungMitGutschriftzeile,
      betraege: [
        { steuersatz: "0", netto: "50.00", steuer: "0.00" },
        { steuersatz: "19", netto: "200.00", steuer: "38.00" },
      ],
      brutto: "200.00",
      positionen: null,
    });
    expect(rueckfall(fields)).toEqual([
      "Vorzeichen der Zeilen fehlt: alle Beträge folgen der Richtung des Belegs. Steht eine Gutschriftzeile auf einer Rechnung, kann die Vorsteuer kippen — bitte am Beleg prüfen",
    ]);
    // Der Hinweis zur abweichenden Summe steht daneben; beide sind gewollt, weil die Abweichung von einem fehlenden
    // Vorzeichen kommen kann.
    expect(fields.warnings).toContain("Summe aus Netto und Steuer weicht vom Gesamtbetrag ab");
  });

  it("warnt auch bei negativ gedrucktem Gesamtbetrag, wenn die Richtung des Belegs positiv gelesen wurde", () => {
    // Eine Gutschrift über −288,00 €, bei der das Modell `istGutschrift: false` liefert und `vorzeichen` auslässt:
    // Die Zeilen werden alle positiv (+288,00 €), der Betrag passt nur im Absolutwert zum gedruckten −288,00 €.
    // Ohne Vorzeichenvergleich in `rueckfallHinweis` bliebe `warnings` komplett leer, und 38,00 € Vorsteuer kippten still.
    const fields = toFields({
      ...rechnungMitGutschriftzeile,
      betraege: [
        { steuersatz: "0", netto: "50.00", steuer: "0.00" },
        { steuersatz: "19", netto: "200.00", steuer: "38.00" },
      ],
      brutto: "-288.00",
      positionen: null,
    });
    expect(rueckfall(fields)).toEqual([
      "Vorzeichen der Zeilen fehlt: alle Beträge folgen der Richtung des Belegs. Steht eine Gutschriftzeile auf einer Rechnung, kann die Vorsteuer kippen — bitte am Beleg prüfen",
    ]);
  });

  it("lässt den Hinweis auf einer Gutschrift unverändert", () => {
    // Die bestehende Meldung für die Gutschrift bleibt Wort für Wort; sie hängt weiter an `istGutschrift`.
    const fields = toFields({
      ...rechnungMitGutschriftzeile,
      istGutschrift: true,
      betraege: [
        { steuersatz: "19", netto: "100.00", steuer: "19.00" },
        { steuersatz: "0", netto: "200.00", steuer: "0.00" },
      ],
    });
    expect(rueckfall(fields)).toEqual(["Vorzeichen der Zeilen fehlt: alle Beträge wurden nach dem Beleg gerichtet"]);
  });
});

describe.skipIf(!testDatabaseUrl)("Rechnung mit Gutschriftzeile: Warnung, Journal und Kz 66 (Postgres, #2485)", () => {
  let documents: typeof import("./index.ts");
  let vat: typeof import("../umsatzsteuer/index.ts");
  let sql: postgres.Sql;
  const actor = "test-user";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    vat = await import("../umsatzsteuer/index.ts");
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    await leeren(sql)`truncate document_cancellations, document_settlements, vat_returns, write_offs, allocations, bank_transactions, bank_imports,
      bank_accounts, cash_entries, journal_lines, journal_entries, document_splits, document_amounts, documents, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, rechtsform)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY', 'ist', 'SKR03', 'einzelunternehmen')`;
  });

  /** Auslesung → Speichern → Buchen, wie die KI-Antwort es durchläuft; `vorzeichen` setzt die 19-%-Zeile. */
  async function belegBuchen(vorzeichen?: "minus") {
    const extraction = await import("./extraction.ts");
    const model = extractionSchema.parse({
      ...rechnungMitGutschriftzeile,
      betraege: [rechnungMitGutschriftzeile.betraege[0]!, { ...rechnungMitGutschriftzeile.betraege[1]!, ...(vorzeichen ? { vorzeichen } : {}) }],
    });
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: model, fields: toFields(model) });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, ++seq, 85]);
    const { id } = await documents.uploadDocument(actor, { bytes, filename: `rueckfall-2485-${seq}.jpg` });
    const beleg = (await documents.getDocument(id))!;
    // Die gesamte gespeicherte Auslesung steht vor dem Buchen bereit: Beträge je Satz und die Zeilen als Positionen.
    expect(beleg.positionen).toHaveLength(2);
    const vorher = (await vat.computeVatFigures({ year: 2026, month: 11 })).kz66;
    await documents.bookDocument(actor, id);
    const [journal] = await sql`select coalesce(sum(debit - credit), 0)::int as saldo from journal_lines where account = '1576'`;
    return {
      warnung: beleg.document.extractionError,
      journal: journal?.saldo as number,
      kz66: (await vat.computeVatFigures({ year: 2026, month: 11 })).kz66 - vorher,
    };
  }

  it("warnt und bucht die Gutschriftzeile als Vorsteuer, solange vorzeichen fehlt", async () => {
    // Der Hang zur Richtung des Kopfes ist der Fehler aus dem Review: 19,00 € Vorsteuer statt einer Berichtigung von
    // 19,00 €, in der Voranmeldung 38,00 € zu viel. Gebucht wird weiter, wie das Modell es geliefert hat; der Hinweis
    // sagt vorher, dass hier etwas nicht stimmen kann.
    const { warnung, journal, kz66 } = await belegBuchen();
    expect(warnung).toContain(
      "Vorzeichen der Zeilen fehlt: 1 von 2 Beträgen folgen der Richtung des Belegs. Steht eine Gutschriftzeile auf einer Rechnung, kann die Vorsteuer kippen — bitte am Beleg prüfen",
    );
    expect({ journal, kz66 }).toEqual({ journal: 1900, kz66: 1900 });
  });

  it("bucht mit vorzeichen: minus die Berichtigung und warnt nicht", async () => {
    // Derselbe Beleg mit dem Vorzeichen, das die Gutschriftzeile trägt: Die Vorsteuer wird um 19,00 € gemindert,
    // Kz 66 steht bei −1900, und der Rückfall greift nirgends — also kein Hinweis.
    const { warnung, journal, kz66 } = await belegBuchen("minus");
    expect(warnung ?? "").not.toContain("Vorzeichen der Zeilen fehlt");
    expect({ journal, kz66 }).toEqual({ journal: -1900, kz66: -1900 });
  });
});
