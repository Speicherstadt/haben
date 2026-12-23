import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { toFields, type Extraction } from "./extraction-schema.ts";

/*
 * Ausgelesene Abrechnung über einen Zeitraum mit einem Satz im Minus (#3005): Ohne Verhältnis der Kosten trägt der Beleg nur
 * die Differenz, und Buchen hält an, bis sie je Steuersatz eingetragen ist. Alle Beträge sind erfunden.
 */

vi.mock("./extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./extraction.ts")>();
  return { ...original, extractionAvailable: vi.fn(() => true), extractDocument: vi.fn() };
});

/** Kosten 7 %: 100,00 € + 7,00 €, Gutschrift 19 %: −20,00 € − 3,80 €; zusammen 83,20 €, gezahlt 50,00 €, Nachzahlung 33,20 € */
const antwort = (brutto: string): Extraction => ({
  lieferant: "Beispiel Hausverwaltung",
  lieferantUstId: null,
  empfaenger: null,
  empfaengerUstId: null,
  rechnungsnummer: "AW-2026-1",
  belegdatum: "2026-11-04",
  faelligAm: null,
  waehrung: "EUR",
  istGutschrift: false,
  betraege: [
    { steuersatz: "19", netto: "-20.00", steuer: "-3.80", vorzeichen: "minus" },
    { steuersatz: "7", netto: "100.00", steuer: "7.00", vorzeichen: "plus" },
  ],
  brutto,
  positionen: null,
  abrechnung: { aufwand: "83.20", zahlungen: ["50.00"], saldo: "33.20" },
  kategorie: "miete",
  hinweis: null,
});

describe.skipIf(!testDatabaseUrl)("Ausgelesene Abrechnung mit einem Satz im Minus (Postgres)", () => {
  let documents: typeof import("./index.ts");
  let extraction: typeof import("./extraction.ts");
  let sql: postgres.Sql;
  const actor = "abrechnung-minus-auslesung-test";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    extraction = await import("./extraction.ts");
    await leeren(sql)`truncate documents, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', 'ist', 'SKR03')`;
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function auslesen(gelesen: Extraction) {
    seq++;
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: gelesen, fields: toFields(gelesen) });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 121, seq % 256]);
    return (await documents.uploadDocument(actor, { bytes, filename: `auslesung-minus-${seq}.jpg` })).id;
  }

  type Eingabe = Parameters<typeof documents.updateDocument>[2];
  type Geladen = NonNullable<Awaited<ReturnType<typeof documents.getDocument>>>;

  /** Eingabe der Maske mit diesen Positionen; Beträge nur bei einem gewöhnlichen Beleg, eine Abrechnung teilt der Server */
  const eingabe = (positionen: readonly (readonly [taxRate: number, net: number, tax: number])[], abrechnung: Geladen["document"]["abrechnung"]) =>
    ({
      ...{ supplierName: "Beispiel Hausverwaltung", supplierUstId: "", invoiceNumber: "AW-2026-1", documentDate: "2026-11-04", dueDate: null },
      ...{ payment: "bank", note: "geprüft", reverseCharge: null, currency: "EUR", exchangeRate: null, statedGross: null, abrechnung },
      positions: positionen.map(([taxRate, net]) => ({ category: "miete", ownAccountId: null, taxRate, net, tax: null, description: "", parentId: null })),
      amounts: abrechnung ? [] : positionen.map(([taxRate, net, tax]) => ({ taxRate, net, tax })),
    }) as unknown as Eingabe;

  const salden = async (id: string) =>
    Object.fromEntries(
      (
        await sql<{ account: string; saldo: number }[]>`select l.account, sum(l.debit - l.credit)::int as saldo
          from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = ${id} group by l.account order by l.account`
      ).map((r) => [r.account, r.saldo]),
    );

  it.each([
    ["die Kosten", "83.20"],
    ["den Saldo", "33.20"],
  ])(
    "hält das Buchen an, bis die Differenz je Satz eingetragen ist (die KI liest %s als Gesamtbetrag)",
    async (_, brutto) => {
      const id = await auslesen(antwort(brutto));
      await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Beträge fehlen/);
      expect(await salden(id)).toEqual({});
      const geladen = (await documents.getDocument(id))!;
      expect([geladen.amounts, geladen.document.statedGross, geladen.document.abrechnung]).toEqual([[], 3_320, null]);
      // 50,00 € Vorauszahlung zu 7 % sind 46,73 € + 3,27 €; es bleiben 7 %: 53,27 € + 3,73 € und 19 %: −20,00 € − 3,80 €
      const jeSatz = [
        [1900, -2_000, -380],
        [700, 5_327, 373],
      ] as const;
      await documents.updateDocument(actor, id, eingabe(jeSatz, null));
      await documents.bookDocument(actor, id);
      expect(await salden(id)).toEqual({ "1571": 373, "1576": -380, "1600": -3_320, "4210": 3_327 });
    },
    30_000,
  );

  it("bucht ohne Minus-Position die gedruckte Steuer je Satz, nicht das Verhältnis der Kosten", async () => {
    // Kosten 100,00 € zu 19 % und 100,00 € zu 7 %, zusammen 226,00 €, gezahlt 126,00 €. Der Beleg druckt die Nachzahlung je
    // Satz: 60,00 € und 40,00 €. Im Verhältnis der Nettokosten wären es je 50,00 € mit 7,98 € und 3,27 € Steuer
    const id = await auslesen({
      ...antwort("100.00"),
      betraege: [
        { steuersatz: "19", netto: "50.42", steuer: "9.58", vorzeichen: "plus" },
        { steuersatz: "7", netto: "37.38", steuer: "2.62", vorzeichen: "plus" },
      ],
      positionen: [
        { beschreibung: "Heizung", steuersatz: "19", netto: "100.00" },
        { beschreibung: "Wasser", steuersatz: "7", netto: "100.00" },
      ],
      abrechnung: { aufwand: "226.00", zahlungen: ["126.00"], saldo: "100.00" },
    });
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ "1571": 262, "1576": 958, "1600": -10_000, "4210": 8_780 });
  }, 30_000);

  it("hält eine Abrechnung ohne Vorauszahlung nicht an, wenn der Beleg die Steuer einen Cent anders druckt", async () => {
    // 19 % auf 100,00 € druckt der Beleg je Zeile gerundet mit 19,01 €; gebucht wird, was er nennt
    const id = await auslesen({
      ...antwort("226.01"),
      betraege: [
        { steuersatz: "19", netto: "100.00", steuer: "19.01", vorzeichen: "plus" },
        { steuersatz: "7", netto: "100.00", steuer: "7.00", vorzeichen: "plus" },
      ],
      abrechnung: { aufwand: "226.01", zahlungen: [], saldo: "226.01" },
    });
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ "1571": 700, "1576": 1_901, "1600": -22_601, "4210": 20_000 });
  }, 30_000);

  it("macht einen angehaltenen Entwurf über „Mit KI neu auslesen“ wieder buchbar", async () => {
    const gelesen = antwort("33.20");
    const id = await auslesen({
      ...gelesen,
      betraege: [
        { steuersatz: "19", netto: "20.00", steuer: "3.80", vorzeichen: "plus" },
        { steuersatz: "7", netto: "100.00", steuer: "7.00", vorzeichen: "plus" },
      ],
      abrechnung: { aufwand: "130.80", zahlungen: ["97.60"], saldo: "33.20" },
    });
    expect((await documents.getDocument(id))!.document.abrechnung).not.toBeNull();
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: gelesen, fields: toFields(gelesen) });
    await (await documents.reextractQueued(actor, id)).work;
    const { amounts, document } = (await documents.getDocument(id))!;
    expect([amounts, document.abrechnung, document.statedGross]).toEqual([[], null, 3_320]);
  }, 30_000);

  it("nennt der Beleg den Saldo je Satz, bleibt der Entwurf speicherbar und buchbar, auch mit einem Rundungscent", async () => {
    // Zwei Vorauszahlungen zu 25,00 € mit 7 % (je 23,36 € + 1,64 €): Der Beleg druckt für die Nachzahlung 19 %: −20,00 € − 3,80 €
    // und 7 %: 53,28 € + 3,72 €; aus dem Netto gerechnet wären es 3,73 €
    const id = await auslesen({
      ...antwort("33.20"),
      betraege: [
        { steuersatz: "19", netto: "-20.00", steuer: "-3.80", vorzeichen: "minus" },
        { steuersatz: "7", netto: "53.28", steuer: "3.72", vorzeichen: "plus" },
      ],
      abrechnung: { aufwand: "83.20", zahlungen: ["25.00", "25.00"], saldo: "33.20" },
    });
    const betraege = [
      [1900, -2_000, -380],
      [700, 5_328, 372],
    ] as const;
    const geladen = (await documents.getDocument(id))!;
    expect(geladen.amounts.map((a) => [a.taxRate, a.net, a.tax])).toEqual(betraege);
    expect(documents.bookingIssueList(geladen.document, geladen.amounts, "2026-12-01", geladen.positionen).filter((h) => h.feld === "amounts")).toEqual([]);
    await documents.updateDocument(actor, id, eingabe(betraege, geladen.document.abrechnung));
    const gespeichert = (await documents.getDocument(id))!;
    expect(gespeichert.amounts.map((a) => [a.taxRate, a.net, a.tax])).toEqual(betraege);
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ "1571": 372, "1576": -380, "1600": -3_320, "4210": 3_328 });
  }, 30_000);
});
