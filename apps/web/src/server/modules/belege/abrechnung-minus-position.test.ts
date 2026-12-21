import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";

/*
 * Abrechnung über einen Zeitraum mit einer Minus-Position (#3005): Kosten 19 % 100,00 € und −20,00 €, 7 % 80,00 € netto,
 * Nachzahlung 100,00 €. Je Satz stehen 80,00 € netto, die Differenz fällt also hälftig, und die gebuchte Vorsteuer ist
 * dieselbe wie ohne eigene Minus-Zeile: 7,98 € und 3,27 €. Alle Beträge sind erfunden.
 */
describe.skipIf(!testDatabaseUrl)("Abrechnung mit Minus-Position: die Vorsteuer folgt den Kosten je Steuersatz (Postgres)", () => {
  let documents: typeof import("./index.ts");
  let cancellation: typeof import("./cancellation.ts");
  let vorschau: typeof import("./buchungsvorschau.ts");
  let sql: postgres.Sql;
  const actor = "abrechnung-minus-test";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    cancellation = await import("./cancellation.ts");
    vorschau = await import("./buchungsvorschau.ts");
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  async function firma(kontenrahmen: "SKR03" | "SKR04", versteuerung: "ist" | "soll") {
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', ${versteuerung}, ${kontenrahmen})`;
  }

  type Eingabe = Parameters<typeof documents.updateDocument>[2];
  type Kosten = readonly (readonly [taxRate: number, net: number])[];

  const MIT_MINUS: Kosten = [
    [1900, 10_000],
    [1900, -2_000],
    [700, 8_000],
  ];
  const VERRECHNET: Kosten = [
    [1900, 8_000],
    [700, 8_000],
  ];

  /** Eingabe, wie die Maske sie schickt: die Kosten als Positionen, dazu der Merker mit der Differenz */
  function eingabe(kosten: Kosten, betrag: number): Eingabe {
    const aufwand = Math.abs(kosten.reduce((summe, [satz, net]) => summe + net + Math.round((net * satz) / 10_000), 0));
    return {
      supplierName: "Beispiel Hausverwaltung",
      supplierUstId: "",
      invoiceNumber: `AM-${seq}`,
      documentDate: "2026-11-04",
      dueDate: null,
      payment: "bank",
      note: "",
      reverseCharge: null,
      currency: "EUR",
      exchangeRate: null,
      positions: kosten.map(([taxRate, net]) => ({ category: "miete", ownAccountId: null, taxRate, net, tax: null, description: "", parentId: null })),
      amounts: [],
      statedGross: null,
      abrechnung: { aufwand, zahlungen: [aufwand - betrag], saldo: betrag, kostensumme: aufwand, betrag },
    } as Eingabe;
  }

  async function hochladen() {
    seq++;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, seq % 256, Math.floor(seq / 256), 78]);
    return (await documents.uploadDocument(actor, { bytes, filename: `abrechnung-minus-${seq}.jpg` })).id;
  }

  async function beleg(kosten: Kosten, betrag: number) {
    const id = await hochladen();
    await documents.updateDocument(actor, id, eingabe(kosten, betrag));
    return id;
  }

  /** Saldo je Konto der Buchungen des Belegs */
  const salden = async (id: string) =>
    (
      await sql<{ account: string; saldo: number }[]>`select l.account, sum(l.debit - l.credit)::int as saldo
        from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = ${id}
        group by l.account order by l.account`
    ).map((r) => [r.account, r.saldo]);

  async function buchen(id: string) {
    await documents.bookDocument(actor, id);
    return salden(id);
  }

  const betragszeilen = async (id: string) =>
    (await sql`select tax_rate, net::int, tax::int from document_amounts where document_id = ${id} order by tax_rate desc`).map((a) => [
      a.tax_rate,
      a.net,
      a.tax,
    ]);

  /** Ein Entwurf, wie Haben ihn bis v0.19.1 gespeichert hat: 19 % mit dem Gewicht 120 statt 80 */
  async function alterEntwurf() {
    const id = await beleg(MIT_MINUS, 10_000);
    await sql`update document_amounts set net = 5042, tax = 958 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 3738, tax = 262 where document_id = ${id} and tax_rate = 700`;
    await sql`update documents set net = 8780, tax = 1220 where id = ${id}`;
    return id;
  }

  it.each([
    { rahmen: "SKR03", art: "ist", vorsteuer: ["1571", "1576"], lieferant: "1600", miete: "4210" },
    { rahmen: "SKR04", art: "soll", vorsteuer: ["1401", "1406"], lieferant: "3300", miete: "6310" },
  ] as const)(
    "bucht die Nachzahlung in $rahmen ($art) wie ohne eigene Minus-Zeile",
    async ({ rahmen, art, vorsteuer, lieferant, miete }) => {
      await firma(rahmen, art);
      const mitMinus = await buchen(await beleg(MIT_MINUS, 10_000));
      expect(mitMinus).toEqual(
        [
          [vorsteuer[0], 327],
          [vorsteuer[1], 798],
          [lieferant, -10_000],
          [miete, 8_875],
        ].sort(([a], [b]) => String(a).localeCompare(String(b))),
      );
      expect(mitMinus).toEqual(await buchen(await beleg(VERRECHNET, 10_000)));
    },
    30_000,
  );

  it("bucht ein Guthaben mit denselben Beträgen im Minus", async () => {
    await firma("SKR03", "soll");
    const id = await beleg(MIT_MINUS, -10_000);
    expect(await betragszeilen(id)).toEqual([
      [1900, -4_202, -798],
      [700, -4_673, -327],
    ]);
    expect(await buchen(id)).toEqual(await buchen(await beleg(VERRECHNET, -10_000)));
  }, 30_000);

  it("hebt sich ein Satz ganz auf, bucht er nichts: die Differenz steht beim anderen Satz", async () => {
    await firma("SKR04", "ist");
    const id = await beleg(
      [
        [1900, 10_000],
        [1900, -10_000],
        [700, 8_000],
      ],
      5_000,
    );
    expect(await buchen(id)).toEqual(await buchen(await beleg([[700, 8_000]], 5_000)));
  }, 30_000);

  it("lehnt das Speichern ab, wenn ein Satz im Minus und ein anderer im Plus ist", async () => {
    await firma("SKR03", "ist");
    const id = await hochladen();
    const kosten: Kosten = [
      [1900, -2_000],
      [700, 10_000],
    ];
    await expect(documents.updateDocument(actor, id, eingabe(kosten, 5_000))).rejects.toThrow(
      /^Bei einem Steuersatz sind die Kosten zusammen im Minus, bei einem anderen im Plus\./,
    );
    // Heben sich alle Kosten auf, ist das ein anderer Grund
    const aufgehoben: Kosten = [
      [1900, 2_000],
      [1900, -2_000],
      [700, 1_000],
      [700, -1_000],
    ];
    await expect(documents.updateDocument(actor, id, eingabe(aufgehoben, 5_000))).rejects.toThrow(
      /^Die Differenz der Abrechnung lässt sich nicht auf die Steuersätze der Kostenpositionen aufteilen;/,
    );
  }, 30_000);

  it("hält einen alten Entwurf mit falscher Aufteilung an; nach dem Speichern bucht er wie die Vorschau", async () => {
    await firma("SKR03", "ist");
    const id = await alterEntwurf();
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Aufteilung der Differenz passt nicht zu den Kostenpositionen/);
    expect(await salden(id)).toEqual([]);
    const gezeigt = await vorschau.buchungsvorschau(id, eingabe(MIT_MINUS, 10_000));
    expect("problem" in gezeigt ? gezeigt.problem : null).toBeNull();
    await documents.updateDocument(actor, id, eingabe(MIT_MINUS, 10_000));
    expect(await buchen(id)).toEqual([
      ["1571", 327],
      ["1576", 798],
      ["1600", -10_000],
      ["4210", 8_875],
    ]);
  }, 30_000);

  it("nennt am Hinweis zur alten Aufteilung das Feld `amounts`; daran erkennt das Formular den Beleg als geändert", async () => {
    await firma("SKR03", "ist");
    const { document, amounts, positionen } = (await documents.getDocument(await alterEntwurf()))!;
    expect(documents.bookingIssueList(document, amounts, "2026-12-01", positionen).map((h) => h.feld)).toEqual(["amounts"]);
  }, 30_000);

  it("hält einen alten Entwurf an, dessen Sätze gegeneinander laufen, und nennt den Grund", async () => {
    await firma("SKR03", "ist");
    const id = await beleg(
      [
        [1900, 2_000],
        [700, 10_000],
      ],
      3_320,
    );
    // Stand v0.19.1: Die Position zu 19 % steht im Minus, die Aufteilung zählt sie trotzdem positiv
    await sql`update document_splits set net = -2000, tax = -380 where document_id = ${id} and tax_rate = 1900`;
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Bei einem Steuersatz sind die Kosten zusammen im Minus/);
    expect(await salden(id)).toEqual([]);
  }, 30_000);

  it("hält auch ohne Minus-Position an, wenn ein Rundungscent die Beträge verschoben hatte", async () => {
    await firma("SKR03", "ist");
    // 100,00 € zu 19 % auf drei Positionen und 100,00 € zu 7 %, nichts vorausgezahlt: 226,00 €
    const kosten: Kosten = [
      [1900, 3_333],
      [1900, 3_333],
      [1900, 3_334],
      [700, 10_000],
    ];
    const ohneZahlung = { ...eingabe(kosten, 22_600), abrechnung: { aufwand: 22_600, zahlungen: [], saldo: 22_600, kostensumme: 22_600, betrag: 22_600 } };
    const id = await hochladen();
    await documents.updateDocument(actor, id, ohneZahlung);
    const richtig = await betragszeilen(id);
    expect(richtig).toEqual([
      [1900, 10_000, 1_900],
      [700, 10_000, 700],
    ]);
    // So stand der Entwurf bis v0.19.1 da: 226,00 € neu verteilt, je Satz 113,00 €
    await sql`update document_amounts set net = 9496, tax = 1804 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 10561, tax = 739 where document_id = ${id} and tax_rate = 700`;
    await sql`update documents set net = 20057, tax = 2543 where id = ${id}`;
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Aufteilung der Differenz passt nicht zu den Kostenpositionen/);
    await documents.updateDocument(actor, id, ohneZahlung);
    expect(await buchen(id)).toEqual([
      ["1571", 700],
      ["1576", 1_900],
      ["1600", -22_600],
      ["4210", 20_000],
    ]);
  }, 30_000);

  it("bucht ohne Vorauszahlung die Steuer jedes Satzes, auch wenn viele Positionen einzeln gerundet sind", async () => {
    await firma("SKR03", "ist");
    // 100,00 € zu 7 % und zehnmal −1,03 € zu 19 %: 107,00 € − (10,30 € + 1,96 €) = 94,74 €
    const id = await beleg([[700, 10_000], ...Array.from({ length: 10 }, () => [1900, -103] as const)], 9_474);
    expect(await buchen(id)).toEqual([
      ["1571", 700],
      ["1576", -196],
      ["1600", -9_474],
      ["4210", 8_970],
    ]);
  }, 30_000);

  it("lässt den festgeschriebenen Beleg stehen: Storno mit seinen Beträgen, die Neuerfassung verlangt neues Speichern", async () => {
    await firma("SKR03", "ist");
    // Gebucht wie bis v0.19.1: Die Positionen tragen das Minus erst nach dem Buchen, sonst hielte die Probe an
    const id = await beleg(
      [
        [1900, 10_000],
        [1900, 2_000],
        [700, 8_000],
      ],
      10_000,
    );
    expect(await betragszeilen(id)).toEqual([
      [1900, 5_042, 958],
      [700, 3_738, 262],
    ]);
    const gebucht = await buchen(id);
    await cancellation.cancelDocument(actor, id, {}, "2026-11-20");
    expect(await betragszeilen(id)).toEqual([
      [1900, 5_042, 958],
      [700, 3_738, 262],
    ]);
    expect(gebucht).toContainEqual(["1576", 958]);
    const neu = await cancellation.reenterDocument(actor, id);
    expect(await betragszeilen(neu)).toEqual([
      [1900, 5_042, 958],
      [700, 3_738, 262],
    ]);
    await sql`update document_splits set net = -2000, tax = -380 where document_id = ${neu} and net = 2000`;
    await expect(documents.bookDocument(actor, neu)).rejects.toThrow(/Aufteilung der Differenz passt nicht/);
  }, 30_000);
});
