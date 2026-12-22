import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { toFields, type Extraction } from "./extraction-schema.ts";

/*
 * Abrechnung über einen Zeitraum nach § 13b und beim innergemeinschaftlichen Erwerb (#3005): Der Beleg weist keine Steuer
 * aus, sein Betrag ist netto, und die Steuer kommt darauf statt aus ihm heraus (§ 13b Abs. 5, § 13a Abs. 1 Nr. 2 UStG). Auslesen,
 * Speichern, „So wird gebucht“ und Buchen müssen dieselben Zahlen nennen. Von Hand gerechnet, alle Beträge erfunden.
 */

vi.mock("./extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./extraction.ts")>();
  return { ...original, extractionAvailable: vi.fn(() => true), extractDocument: vi.fn() };
});

type Rahmen = "SKR03" | "SKR04";
type Zeile = readonly [satz: string, netto: string, steuer: string];
const KONTEN = {
  SKR03: { lieferant: "1600", steuer: "1787", vorsteuer: "1577", erwerbsteuer: "1774", erwerbsvorsteuer: "1574", fremdleistung: "3100", ware: "3200" },
  SKR04: { lieferant: "3300", steuer: "3837", vorsteuer: "1407", erwerbsteuer: "3804", erwerbsvorsteuer: "1404", fremdleistung: "5900", ware: "5200" },
} as const;

const zeilen = (...z: (readonly [satz: string, netto: string])[]): Extraction["positionen"] =>
  z.map(([steuersatz, netto], i) => ({ beschreibung: `Posten ${i + 1}`, steuersatz, netto })) as Extraction["positionen"];

/** Beleg ohne Umsatzsteuer: `aufwand` abzüglich `zahlungen` ergibt `rest`; ohne `saldo` nennt der Beleg den Rest nicht */
function antwort(
  { aufwand, zahlungen = [], rest, saldo = rest }: { aufwand: string; zahlungen?: string[]; rest: string; saldo?: string | null },
  mehr: Partial<Extraction> = {},
): Extraction {
  return {
    ...{ lieferant: "Example Cloud Ltd", lieferantUstId: "IE1234567T", empfaenger: null, empfaengerUstId: null, rechnungsnummer: "VA-1" },
    ...{ belegdatum: "2026-11-04", faelligAm: null, waehrung: "EUR", istGutschrift: false, kategorie: "fremdleistung" as const, hinweis: null },
    ...{ betraege: [{ steuersatz: "0", netto: rest, steuer: "0.00", vorzeichen: "plus" }], brutto: rest, positionen: null, reverseCharge: "eu" as const },
    ...{ abrechnung: { aufwand, zahlungen, saldo } },
    ...mehr,
  };
}

describe.skipIf(!testDatabaseUrl)("Abrechnung nach § 13b und Erwerb: der Betrag ist netto (Postgres)", () => {
  let documents: typeof import("./index.ts");
  let extraction: typeof import("./extraction.ts");
  let vorschau: typeof import("./buchungsvorschau.ts");
  let sql: postgres.Sql;
  const actor = "abrechnung-13b-test";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    extraction = await import("./extraction.ts");
    vorschau = await import("./buchungsvorschau.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function firma(rahmen: Rahmen = "SKR03", versteuerung: "ist" | "soll" = "ist") {
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', ${versteuerung}, ${rahmen})`;
  }

  async function auslesen(gelesen: Extraction) {
    seq++;
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: gelesen, fields: toFields(gelesen) });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 113, seq % 256]);
    return (await documents.uploadDocument(actor, { bytes, filename: `abrechnung-13b-${seq}.jpg` })).id;
  }

  type Eingabe = Parameters<typeof documents.updateDocument>[2];
  /** Was die Maske aus dem geladenen Beleg schickt, wenn niemand etwas ändert */
  async function unveraendert(id: string, mehr: Record<string, unknown> = {}): Promise<Eingabe> {
    const { document: d, positionen } = (await documents.getDocument(id))!;
    return {
      ...{ supplierName: d.supplierName, supplierUstId: d.supplierUstId, invoiceNumber: d.invoiceNumber, documentDate: d.documentDate, dueDate: d.dueDate },
      ...{ payment: "bank", note: "", reverseCharge: d.reverseCharge, currency: d.currency, exchangeRate: null, amounts: [], statedGross: d.statedGross },
      positions: positionen.map((p) => ({
        ...{ category: p.category, ownAccountId: null, taxRate: p.taxRate, net: p.net, description: p.description },
        ...{ tax: p.category === "privatentnahme" ? p.tax : null, parentId: p.parentId ?? null },
      })),
      abrechnung: d.abrechnung,
      ...mehr,
    } as unknown as Eingabe;
  }
  const speichern = async (id: string, mehr: Record<string, unknown> = {}) => documents.updateDocument(actor, id, await unveraendert(id, mehr));
  const zeilenAm = async (id: string) => (await documents.getDocument(id))!.amounts.map((a) => [a.taxRate, a.net, a.tax]);
  const hinweise = async (id: string) => {
    const { document, amounts, positionen } = (await documents.getDocument(id))!;
    return documents.bookingIssueList(document, amounts, "2026-12-01", positionen).map((h) => h.text);
  };

  const jeKonto = (zeilenJeKonto: readonly { account: string; saldo: number }[]) => {
    const summe = new Map<string, number>();
    for (const z of zeilenJeKonto) summe.set(z.account, (summe.get(z.account) ?? 0) + z.saldo);
    return Object.fromEntries(summe);
  };
  /** Saldo je Konto, wie das Journal ihn nach dem Buchen trägt */
  const gebucht = async (id: string) => {
    await documents.bookDocument(actor, id);
    return jeKonto(
      await sql<{ account: string; saldo: number }[]>`select l.account, (l.debit - l.credit)::int as saldo
        from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = ${id}`,
    );
  };
  /** Saldo je Konto, wie „So wird gebucht“ ihn aus dem Formular zeigt */
  const vorgeschaut = async (id: string) => {
    const v = await vorschau.buchungsvorschau(id, await unveraendert(id));
    if ("problem" in v) throw new Error(v.problem);
    return jeKonto(v.buchungen.flatMap((b) => b.zeilen.map((z) => ({ account: z.account, saldo: z.debit - z.credit }))));
  };

  const irland = { aufwand: "115.44", rest: "115.44" };
  const bau = { aufwand: "9500.00", zahlungen: ["5000.00"], rest: "4500.00" };
  type Fall = [rahmen: Rahmen, name: string, gelesen: Extraction, netto: number, steuer: number, konten: "13b" | "erwerb"];
  const FAELLE: Fall[] = [
    ["SKR03", "Verbrauchsabrechnung aus Irland mit Saldo", antwort(irland), 11_544, 2_193, "13b"],
    ["SKR04", "Verbrauchsabrechnung aus Irland ohne Saldo", antwort({ ...irland, saldo: null }), 11_544, 2_193, "13b"],
    ["SKR04", "mehrere Kostenpositionen, nichts vorausgezahlt", antwort(irland, { positionen: zeilen(["0", "100.00"], ["0", "15.44"]) }), 11_544, 2_193, "13b"],
    [
      "SKR04",
      "Bauleistungen mit Abschlag, zwei Positionen",
      antwort(bau, { reverseCharge: "bau", lieferantUstId: null, positionen: zeilen(["0", "9000.00"], ["0", "500.00"]) }),
      450_000,
      85_500,
      "13b",
    ],
    [
      "SKR03",
      "Bauleistungen mit Abschlag, ohne Positionen und ohne Saldo",
      antwort({ ...bau, saldo: null }, { reverseCharge: "bau", lieferantUstId: null }),
      450_000,
      85_500,
      "13b",
    ],
    [
      "SKR03",
      "mehr vorausgezahlt als verbraucht",
      antwort({ aufwand: "100.00", zahlungen: ["150.00"], rest: "50.00" }, { positionen: zeilen(["0", "80.00"], ["0", "20.00"]) }),
      -5_000,
      -950,
      "13b",
    ],
    // Der Erwerb hat in jedem Rahmen eigene Konten
    ...(["SKR03", "SKR04"] as const).map((rahmen): Fall => {
      const gelesen = antwort({ aufwand: "300.00", zahlungen: ["100.00"], rest: "200.00" }, { reverseCharge: "ig_erwerb", kategorie: "wareneinkauf" });
      return [rahmen, "innergemeinschaftlicher Erwerb mit Abschlag", gelesen, 20_000, 3_800, "erwerb"];
    }),
  ];

  it.each(FAELLE)(
    "%s, %s: unverändert gespeichert, vorgeschaut und gebucht mit dem Betrag des Belegs",
    async (rahmen, _, gelesen, netto, steuer, art) => {
      const k = KONTEN[rahmen];
      const erwartet =
        art === "erwerb"
          ? { [k.ware]: netto, [k.erwerbsvorsteuer]: steuer, [k.erwerbsteuer]: -steuer, [k.lieferant]: -netto }
          : { [k.fremdleistung]: netto, [k.vorsteuer]: steuer, [k.steuer]: -steuer, [k.lieferant]: -netto };
      await firma(rahmen, rahmen === "SKR03" ? "ist" : "soll");
      const id = await auslesen(gelesen);
      expect(await zeilenAm(id)).toEqual([[1900, netto, steuer]]);
      const schau = await vorgeschaut(id).catch((e: Error) => e.message);
      await speichern(id);
      expect({ gespeichert: await zeilenAm(id), schau }).toEqual({ gespeichert: [[1900, netto, steuer]], schau: erwartet });
      expect(await hinweise(id)).toEqual([]);
      expect(await gebucht(id)).toEqual(erwartet);
    },
    30_000,
  );

  /** Was der Beleg druckt: je Satz Netto, Steuer immer 0,00 €, auch wenn das Modell den Satz daneben liest */
  const ohneSteuer = (...z: (readonly [satz: string, netto: string])[]) =>
    z.map(([steuersatz, netto]) => ({ steuersatz, netto, steuer: "0.00", vorzeichen: netto.startsWith("-") ? "minus" : "plus" })) as Extraction["betraege"];

  it.each<[string, Extraction, [number, number, number][]]>([
    ["ein Satz", antwort(irland, { betraege: ohneSteuer(["19", "115.44"]), positionen: zeilen(["19", "100.00"], ["19", "15.44"]) }), [[1900, 11_544, 2_193]]],
    [
      "zwei Sätze, 200,00 € Kosten und 150,00 € gezahlt: je 25,00 €",
      antwort(
        { aufwand: "200.00", zahlungen: ["150.00"], rest: "50.00" },
        { betraege: ohneSteuer(["19", "100.00"], ["7", "100.00"]), positionen: zeilen(["19", "100.00"], ["7", "100.00"]) },
      ),
      [
        [1900, 2_500, 475],
        [700, 2_500, 175],
      ],
    ],
    [
      "ein Satz im Minus, nichts vorausgezahlt: je Satz sein Netto",
      antwort(
        { aufwand: "80.00", rest: "80.00" },
        { betraege: ohneSteuer(["19", "100.00"], ["7", "-20.00"]), positionen: zeilen(["19", "100.00"], ["7", "-20.00"]) },
      ),
      [
        [1900, 10_000, 1_900],
        [700, -2_000, -140],
      ],
    ],
  ])(
    "das Modell liest den Steuersatz neben 0,00 € Steuer: %s",
    async (_, gelesen, erwartet) => {
      await firma();
      const id = await auslesen(gelesen);
      expect(await zeilenAm(id)).toEqual(erwartet);
      expect((await documents.getDocument(id))!.positionen).toHaveLength(gelesen.positionen!.length);
      expect(await hinweise(id)).toEqual([]);
      await speichern(id);
      expect(await zeilenAm(id)).toEqual(erwartet);
      const netto = erwartet.reduce((summe, [, net]) => summe + net, 0);
      expect((await gebucht(id))["1600"]).toBe(-netto);
    },
    30_000,
  );

  it("Privatanteil 20 %: die Verbindlichkeit bleibt beim Betrag des Belegs", async () => {
    await firma();
    await sql`update company set private_shares = '{"fremdleistung": 20}'::jsonb`;
    const id = await auslesen(antwort(irland));
    await speichern(id);
    expect(await zeilenAm(id)).toEqual([[1900, 11_544, 2_193]]);
    const schau = await vorgeschaut(id);
    expect(schau).toMatchObject({ "1600": -11_544, "1787": -2_193 });
    expect(await gebucht(id)).toEqual(schau);
  }, 30_000);

  describe("Entwurf, den Haben bis v0.19.1 gespeichert hat: 97,01 € und 18,43 € aus 115,44 €", () => {
    const veralten = async (id: string) => {
      await sql`update document_amounts set net = 9701, tax = 1843 where document_id = ${id}`;
      await sql`update documents set net = 9701, tax = 1843 where id = ${id}`;
    };
    const veraltet = /^Der Betrag ist netto 97,01\s€, die Differenz der Abrechnung 115,44\s€; speichere den Beleg neu$/;

    it.each([
      ["mit Saldo", "115.44"],
      ["ohne Saldo", null],
    ])(
      "hält mit einem Hinweis an und ist nach dem Speichern richtig: %s",
      async (_, saldo) => {
        await firma();
        const id = await auslesen(antwort({ ...irland, saldo }));
        await veralten(id);
        expect(await hinweise(id)).toEqual([expect.stringMatching(veraltet)]);
        await expect(documents.bookDocument(actor, id)).rejects.toThrow(/speichere den Beleg neu/);
        await speichern(id);
        expect(await hinweise(id)).toEqual([]);
        expect(await gebucht(id)).toEqual({ "3100": 11_544, "1577": 2_193, "1787": -2_193, "1600": -11_544 });
      },
      30_000,
    );

    it("gebucht bleibt er unverändert; stornieren und neu erfassen bucht richtig", async () => {
      await firma();
      const id = await auslesen(antwort({ ...irland, saldo: null }));
      const { abrechnung } = (await documents.getDocument(id))!.document;
      // Damals ließ die Probe ihn durch: Ohne Merker bucht er heute wie damals
      await veralten(id);
      await sql`update document_splits set net = 9701, tax = 1843 where document_id = ${id}`;
      await sql`update documents set abrechnung = null where id = ${id}`;
      const alt = { "3100": 9_701, "1577": 1_843, "1787": -1_843, "1600": -9_701 };
      expect(await gebucht(id)).toEqual(alt);
      await documents.cancelDocument(actor, id, { reason: "Betrag zu niedrig", allocationIds: [] }, "2026-12-01");
      expect(await zeilenAm(id)).toEqual([[1900, 9_701, 1_843]]);
      const neuId = await documents.reenterDocument(actor, id);
      await sql`update document_splits set net = 11544, tax = 2193 where document_id = ${neuId}`;
      await sql`update documents set abrechnung = ${JSON.stringify(abrechnung)}::text::jsonb where id = ${neuId}`;
      expect(await hinweise(neuId)).toEqual([expect.stringMatching(veraltet)]);
      await speichern(neuId);
      expect(await gebucht(neuId)).toEqual({ "3100": 11_544, "1577": 2_193, "1787": -2_193, "1600": -11_544 });
    }, 30_000);
  });

  it("verschobene Aufteilung auf zwei Sätze hält an, auch wenn die Summe stimmt", async () => {
    await firma();
    const betraege = ohneSteuer(["19", "100.00"], ["7", "100.00"]);
    const id = await auslesen(antwort({ aufwand: "200.00", rest: "200.00" }, { betraege, positionen: zeilen(["19", "100.00"], ["7", "100.00"]) }));
    expect(await hinweise(id)).toEqual([]);
    await sql`update document_amounts set net = 9000, tax = 1710 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 11000, tax = 770 where document_id = ${id} and tax_rate = 700`;
    expect(await hinweise(id)).toEqual([expect.stringMatching(/passt nicht zu den Kostenpositionen/)]);
    await speichern(id);
    expect(await hinweise(id)).toEqual([]);
  }, 30_000);

  it("§ 13b von Hand an einer Abrechnung, die Umsatzsteuer ausweist: Buchen hält an", async () => {
    await firma();
    const mitSteuer = [{ steuersatz: "19", netto: "100.00", steuer: "19.00", vorzeichen: "plus" }] as Extraction["betraege"];
    const id = await auslesen(antwort({ aufwand: "119.00", rest: "119.00" }, { betraege: mitSteuer, lieferantUstId: null }));
    expect(await zeilenAm(id)).toEqual([[1900, 10_000, 1_900]]);
    await speichern(id, { reverseCharge: "eu" });
    expect(await hinweise(id)).toEqual([expect.stringMatching(/ergeben netto 100,00\s€, die Kosten des Zeitraums sind 119,00\s€/)]);
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/prüfe die Auswahl unter „Umsatzsteuer“/);
    // Ohne § 13b ist er wieder, wie der Beleg ihn nennt
    await speichern(id, { reverseCharge: null });
    expect(await zeilenAm(id)).toEqual([[1900, 10_000, 1_900]]);
    expect(await hinweise(id)).toEqual([]);
  }, 30_000);

  it("§ 13b von Hand, nachdem Haben die Steuer schon herausgerechnet hat: mit den Kosten ohne Abzug bucht der Beleg richtig", async () => {
    await firma();
    // Das Modell liest 19 % neben 0,00 € und erkennt § 13b nicht: Haben hält die 115,44 € für brutto
    const id = await auslesen(antwort(irland, { betraege: ohneSteuer(["19", "115.44"]), reverseCharge: null }));
    expect(await zeilenAm(id)).toEqual([[1900, 9_701, 1_843]]);
    await speichern(id, { reverseCharge: "eu" });
    expect(await hinweise(id)).toEqual([expect.stringMatching(/115,44\s€\. Weist der Beleg keine Umsatzsteuer aus, trag die Kosten ohne Abzug ein/)]);
    const { positions = [] } = await unveraendert(id);
    await speichern(id, { positions: positions.map((p) => ({ ...p, net: 11_544 })) });
    expect(await hinweise(id)).toEqual([]);
    expect(await gebucht(id)).toEqual({ "3100": 11_544, "1577": 2_193, "1787": -2_193, "1600": -11_544 });
  }, 30_000);

  // Brutto 1.190,00 € mit 595,00 € oder 190,00 € gezahlt, 119,00 € mit 178,50 € gezahlt. Ohne Aufstellung trägt die Position den Rest
  it.each<[string, Parameters<typeof antwort>[0], netto: string, steuer: string, positionen: Extraction["positionen"], hinweis: RegExp]>([
    ["ohne Aufstellung", { aufwand: "1190.00", zahlungen: ["595.00"], rest: "595.00" }, "500.00", "95.00", null, /netto 500,00\s€, .* sind 1\.190,00\s€/],
    ["Guthaben ohne Aufstellung", { aufwand: "119.00", zahlungen: ["178.50"], rest: "59.50" }, "50.00", "9.50", null, /netto 50,00\s€, .* sind 119,00\s€/],
    [
      "der Rest ist so hoch wie das Netto",
      { aufwand: "1190.00", zahlungen: ["190.00"], rest: "1000.00" },
      "1000.00",
      "190.00",
      zeilen(["19", "1000.00"]),
      /netto 1\.000,00\s€, .* sind 1\.190,00\s€/,
    ],
  ])(
    "§ 13b von Hand an einer Abrechnung mit Umsatzsteuer und Abschlag, %s: hält an",
    async (_, beleg, netto, steuer, positionen, hinweis) => {
      await firma();
      const betraege = [{ steuersatz: "19", netto, steuer, vorzeichen: "plus" }] as Extraction["betraege"];
      const id = await auslesen(antwort(beleg, { betraege, positionen, lieferantUstId: null }));
      await speichern(id, { reverseCharge: "eu" });
      expect(await hinweise(id)).toEqual([expect.stringMatching(hinweis)]);
      await expect(documents.bookDocument(actor, id)).rejects.toThrow(/Noch nicht bereit/);
    },
    30_000,
  );

  it.each<[string, Extraction, betrag: [number, number, number]]>([
    [
      "Guthaben so hoch wie die Kosten samt Steuer",
      antwort({ aufwand: "100.00", zahlungen: ["219.00"], rest: "119.00" }, { positionen: zeilen(["0", "80.00"], ["0", "20.00"]) }),
      [1900, -11_900, -2_261],
    ],
    ["Rest von 0,05 €, die Steuer liegt im Spielraum der Rundung", antwort({ aufwand: "9500.00", zahlungen: ["9499.95"], rest: "0.05" }), [1900, 5, 1]],
  ])(
    "%s: kein Hinweis bei einem Beleg nach § 13b",
    async (_, gelesen, betrag) => {
      await firma();
      const id = await auslesen(gelesen);
      await speichern(id);
      expect(await hinweise(id)).toEqual([]);
      expect(await zeilenAm(id)).toEqual([betrag]);
    },
    30_000,
  );

  it.each<[string, Parameters<typeof antwort>[0], Zeile[], hinweis: RegExp]>([
    // 100,03 € zu 19 % sind 19,01 €
    ["einen Cent", { aufwand: "119.03", rest: "119.03" }, [["19", "100.03", "19.00"]], /netto 100,03\s€, .* sind 119,03\s€/],
    // 80,00 € zu 19 % sind 15,20 €; je Zeile gerundet kommen fünf Cent dazu, und die Zeilen hat das Modell nicht gelesen
    [
      "je Zeile um fünf Cent",
      { aufwand: "309.25", rest: "309.25" },
      [
        ["19", "80.00", "15.25"],
        ["7", "200.00", "14.00"],
      ],
      /netto 280,00\s€, .* sind 309,25\s€/,
    ],
    [
      "mit Abschlag um fünf Cent",
      { aufwand: "309.25", zahlungen: ["154.60"], rest: "154.65" },
      [
        ["19", "40.00", "7.65"],
        ["7", "100.00", "7.00"],
      ],
      /netto 140,00\s€, .* sind 309,25\s€/,
    ],
  ])(
    "Steuer auf dem Beleg %s anders gerundet, § 13b von Hand: hält trotzdem an",
    async (_, beleg, saetze, hinweis) => {
      await firma();
      const betraege = saetze.map(([steuersatz, netto, steuer]) => ({ steuersatz, netto, steuer, vorzeichen: "plus" })) as Extraction["betraege"];
      const id = await auslesen(antwort(beleg, { betraege, lieferantUstId: null }));
      await speichern(id, { reverseCharge: "eu" });
      expect(await hinweise(id)).toEqual([expect.stringMatching(hinweis)]);
    },
    30_000,
  );

  it("drei Positionen zu 0,05 €: die Steuer liegt im Spielraum der Rundung, der Beleg ist trotzdem buchbar", async () => {
    await firma();
    const id = await auslesen(antwort({ aufwand: "0.15", rest: "0.15" }, { positionen: zeilen(["0", "0.05"], ["0", "0.05"], ["0", "0.05"]) }));
    await speichern(id);
    expect(await zeilenAm(id)).toEqual([[1900, 15, 3]]);
    expect(await hinweise(id)).toEqual([]);
  }, 30_000);

  it("ein Cent zwischen zwei Sätzen verschoben: hält an, weil der Beleg keine Steuer rundet", async () => {
    await firma();
    const betraege = ohneSteuer(["19", "100.00"], ["7", "100.00"]);
    const id = await auslesen(antwort({ aufwand: "200.00", rest: "200.00" }, { betraege, positionen: zeilen(["19", "100.00"], ["7", "100.00"]) }));
    await sql`update document_amounts set net = 9999, tax = 1900 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 10001, tax = 700 where document_id = ${id} and tax_rate = 700`;
    expect(await hinweise(id)).toEqual([expect.stringMatching(/passt nicht zu den Kostenpositionen/)]);
  }, 30_000);

  it("Fremdwährung: vergleicht nicht den Betrag in Euro mit der Differenz in Dollar", async () => {
    await firma();
    await sql`insert into exchange_rates (currency, month, rate, source) values ('USD', '2026-11', 1.0810, 'manuell') on conflict do nothing`;
    const id = await auslesen(antwort({ ...irland, saldo: null }, { waehrung: "USD", reverseCharge: "drittland", lieferantUstId: null }));
    // 115,44 USD / 1,0810 = 106,79 €
    expect(await zeilenAm(id)).toEqual([[1900, 10_679, 2_029]]);
    expect(await hinweise(id)).toEqual([]);
  }, 30_000);
});
