import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { toFields, type Extraction } from "./extraction-schema.ts";

/*
 * Probe der Aufteilung vor dem Buchen einer Abrechnung über einen Zeitraum (#3005, `abrechnungAufteilungIssue`): Richtige
 * Belege hält sie nicht an, alte Entwürfe mit verschobener Steuer schon, auch nach Storno und Neuerfassung. Von Hand
 * gerechnet, alle Beträge erfunden.
 */

vi.mock("./extraction.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("./extraction.ts")>();
  return { ...original, extractionAvailable: vi.fn(() => true), extractDocument: vi.fn() };
});

type Zeile = readonly [satz: string, netto: string, steuer: string];
const betraege = (...zeilen: Zeile[]): Extraction["betraege"] =>
  zeilen.map(([steuersatz, netto, steuer]) => ({ steuersatz, netto, steuer, vorzeichen: netto.startsWith("-") ? "minus" : "plus" })) as Extraction["betraege"];
const zeilen = (...z: (readonly [string, string])[]): Extraction["positionen"] =>
  z.map(([steuersatz, netto], i) => ({ beschreibung: `Posten ${i + 1}`, steuersatz, netto })) as Extraction["positionen"];

/** Abrechnung ohne Vorauszahlung: Der Beleg nennt die Kosten, nichts ist abgezogen */
const antwort = (brutto: string, mehr: Partial<Extraction>): Extraction => ({
  ...{ lieferant: "Beispiel Hausverwaltung", lieferantUstId: null, empfaenger: null, empfaengerUstId: null, rechnungsnummer: "AW-3" },
  ...{ belegdatum: "2026-11-04", faelligAm: null, waehrung: "EUR", istGutschrift: false, kategorie: "miete" as const, hinweis: null },
  ...{ betraege: [], brutto, positionen: null, abrechnung: { aufwand: brutto, zahlungen: [], saldo: brutto } },
  ...mehr,
});

describe.skipIf(!testDatabaseUrl)("Abrechnung: Probe der Aufteilung vor dem Buchen (Postgres)", () => {
  let documents: typeof import("./index.ts");
  let extraction: typeof import("./extraction.ts");
  let sql: postgres.Sql;
  const actor = "abrechnung-probe-test";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    extraction = await import("./extraction.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function firma(rahmen: "SKR03" | "SKR04" = "SKR03", privat: Record<string, number> = {}) {
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer, private_shares)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', 'ist', ${rahmen}, false, ${JSON.stringify(privat)}::text::jsonb)`;
  }
  async function auslesen(gelesen: Extraction) {
    seq++;
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: gelesen, fields: toFields(gelesen) });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 133, seq % 256]);
    return (await documents.uploadDocument(actor, { bytes, filename: `abrechnung-probe-${seq}.jpg` })).id;
  }
  type Eingabe = Parameters<typeof documents.updateDocument>[2];
  /** Speichern ohne Änderung: was die Maske aus dem geladenen Beleg schickt */
  async function unveraendertSpeichern(id: string, mehr: Record<string, unknown> = {}) {
    const { document: d, positionen } = (await documents.getDocument(id))!;
    const eingabe = {
      ...{ supplierName: d.supplierName, supplierUstId: d.supplierUstId, invoiceNumber: d.invoiceNumber, documentDate: d.documentDate, dueDate: d.dueDate },
      ...{ payment: "bank", note: "", reverseCharge: d.reverseCharge, currency: d.currency, exchangeRate: null, amounts: [], statedGross: d.statedGross },
      positions: positionen.map((p) => ({
        ...{ category: p.category, ownAccountId: null, taxRate: p.taxRate, net: p.net, description: p.description },
        ...{ tax: p.category === "privatentnahme" ? p.tax : null, parentId: p.parentId ?? null },
      })),
      abrechnung: d.abrechnung,
      ...mehr,
    };
    await documents.updateDocument(actor, id, eingabe as unknown as Eingabe);
  }
  const salden = async (id: string) =>
    Object.fromEntries(
      (
        await sql<{ account: string; saldo: number }[]>`select l.account, sum(l.debit - l.credit)::int as saldo
          from journal_lines l join journal_entries e on e.id = l.entry_id where e.source_id = ${id} group by l.account order by l.account`
      ).map((r) => [r.account, r.saldo]),
    );
  const hinweise = async (id: string) => {
    const { document, amounts, positionen } = (await documents.getDocument(id))!;
    return documents.bookingIssueList(document, amounts, "2026-12-01", positionen).map((h) => h.text);
  };
  const zeilenAm = async (id: string) => (await documents.getDocument(id))!.amounts.map((a) => [a.taxRate, a.net, a.tax]);

  describe("hält einen richtig ausgelesenen Beleg nicht an", () => {
    it.each<[string, Extraction, Record<string, number>]>([
      ["ein Satz, eine Position", antwort("119.00", { betraege: betraege(["19", "100.00", "19.00"]) }), {}],
      ["ein Satz, Steuer einen Cent anders gedruckt", antwort("119.01", { betraege: betraege(["19", "100.00", "19.01"]) }), {}],
      ["ein Satz, Steuer laut Beleg je Zeile gerundet: 19,03 € statt 19,00 €", antwort("119.03", { betraege: betraege(["19", "100.00", "19.03"]) }), {}],
      ["zwei Sätze ohne Kostenzeilen, Steuer 19,03 €", antwort("226.03", { betraege: betraege(["19", "100.00", "19.03"], ["7", "100.00", "7.00"]) }), {}],
      ["zwei Sätze ohne Kostenzeilen", antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]) }), {}],
      [
        "zwei Sätze mit Kostenzeilen",
        antwort("226.00", {
          betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]),
          positionen: zeilen(["19", "33.33"], ["19", "33.33"], ["19", "33.34"], ["7", "100.00"]),
        }),
        {},
      ],
      ["drei Sätze, einer zu 0 %", antwort("326.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"], ["0", "100.00", "0.00"]) }), {}],
      ["Privatanteil 20 %, zwei Sätze", antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]) }), { miete: 20 }],
      [
        "Privatanteil 33 % je Kostenzeile",
        antwort("226.00", {
          betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]),
          positionen: zeilen(["19", "33.33"], ["19", "33.33"], ["19", "33.34"], ["7", "100.00"]),
        }),
        { miete: 33 },
      ],
      ["ganz privat", antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]) }), { miete: 100 }],
      [
        "Storno",
        antwort("-226.00", {
          betraege: betraege(["19", "-100.00", "-19.00"], ["7", "-100.00", "-7.00"]),
          abrechnung: { aufwand: "-226.00", zahlungen: [], saldo: "-226.00" },
        }),
        {},
      ],
      [
        "Nullzeile zu 0 % in den Beträgen",
        antwort("226.00", {
          betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"], ["0", "0.00", "0.00"]),
          positionen: zeilen(["19", "100.00"], ["7", "100.00"]),
        }),
        {},
      ],
      [
        "kostenlose Zeile zu 0 % in der Aufstellung",
        antwort("226.00", {
          betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]),
          positionen: zeilen(["19", "100.00"], ["7", "100.00"], ["0", "0.00"]),
        }),
        {},
      ],
      [
        "ein Satz, dazu eine kostenlose Zeile zu 0 %",
        antwort("119.00", { betraege: betraege(["19", "100.00", "19.00"]), positionen: zeilen(["19", "100.00"], ["0", "0.00"]) }),
        {},
      ],
      [
        "Kostenzeilen je Zeile gerundet, 12 Zeilen",
        antwort("26.18", { betraege: betraege(["19", "22.00", "4.18"]), positionen: zeilen(...Array.from({ length: 12 }, () => ["19", "1.83"] as const)) }),
        {},
      ],
      [
        // 12 × 1,83 € = 21,96 €, gedruckt 22,00 € + 4,18 €; dazu 10,00 € + 0,70 €: 36,88 €
        "zwei Sätze, Netto je Satz laut Beleg 4 Cent über den 12 gerundeten Zeilen",
        antwort("36.88", {
          betraege: betraege(["19", "22.00", "4.18"], ["7", "10.00", "0.70"]),
          positionen: zeilen(...Array.from({ length: 12 }, () => ["19", "1.83"] as const), ["7", "10.00"]),
        }),
        {},
      ],
    ])(
      "%s",
      async (_, gelesen, privat) => {
        await firma("SKR03", privat);
        const id = await auslesen(gelesen);
        expect((await documents.getDocument(id))!.document.abrechnung).not.toBeNull();
        expect(await hinweise(id)).toEqual([]);
        await expect(documents.bookDocument(actor, id)).resolves.not.toThrow();
      },
      30_000,
    );
  });

  describe("§ 13b und Erwerb ohne Vorauszahlung", () => {
    // Verbrauchsabrechnung eines Anbieters aus Irland: 115,44 € ohne Umsatzsteuer, § 13b mit 19 % = 21,93 €
    const eu = (saldo: string | null, positionen: Extraction["positionen"] = null) =>
      antwort("115.44", {
        ...{ lieferant: "Example Cloud Ltd", lieferantUstId: "IE1234567T", reverseCharge: "eu" as const },
        ...{ betraege: betraege(["0", "115.44", "0.00"]), positionen, abrechnung: { aufwand: "115.44", zahlungen: [], saldo } },
      });
    it.each([
      ["mit Saldo", eu("115.44")],
      ["ohne Saldo", eu(null)],
      ["mit zwei Kostenzeilen", eu("115.44", zeilen(["0", "100.00"], ["0", "15.44"]))],
      ["innergemeinschaftlicher Erwerb", { ...eu("115.44"), reverseCharge: "ig_erwerb" as const, kategorie: "wareneinkauf" as const }],
    ])(
      "hält die Probe nicht an: %s",
      async (_, gelesen) => {
        await firma();
        const id = await auslesen(gelesen);
        expect(await zeilenAm(id)).toEqual([[1900, 11_544, 2_193]]);
        await documents.bookDocument(actor, id);
        expect((await salden(id))["1600"]).toBe(-11_544);
      },
      30_000,
    );
    it("Schlussrechnung über Bauleistungen mit Abschlag bucht den Restbetrag", async () => {
      await firma();
      // Leistung 9.500,00 €, Abschlag 5.000,00 €, Rest 4.500,00 € ohne Umsatzsteuer (§ 13b Abs. 2 Nr. 4)
      const id = await auslesen(
        antwort("4500.00", {
          ...{ reverseCharge: "bau" as const, betraege: betraege(["0", "4500.00", "0.00"]), positionen: zeilen(["0", "9000.00"], ["0", "500.00"]) },
          abrechnung: { aufwand: "9500.00", zahlungen: ["5000.00"], saldo: "4500.00" },
        }),
      );
      await documents.bookDocument(actor, id);
      expect((await salden(id))["1600"]).toBe(-450_000);
    }, 30_000);
  });

  it("Vorauszahlung laut Beleg 0,00 €: ein alter Entwurf mit verschobener Steuer hält an", async () => {
    await firma();
    const gelesen = antwort("226.00", {
      ...{ betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: KOSTEN },
      abrechnung: { aufwand: "226.00", zahlungen: ["0.00"], saldo: "226.00" },
    });
    const id = await auslesen(gelesen);
    await verschieben(id);
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/passt nicht zu den Kostenpositionen/);
  }, 30_000);

  it("Vorauszahlung laut Beleg 0,00 €: auch die Neuerfassung nach dem Storno bucht nicht wieder die verschobene Steuer", async () => {
    await firma();
    const id = await auslesen(
      antwort("226.00", {
        ...{ betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: KOSTEN },
        abrechnung: { aufwand: "226.00", zahlungen: ["0.00"], saldo: "226.00" },
      }),
    );
    // Gebucht wie bis v0.19.1, siehe „Rat der Doku“
    await verschieben(id);
    await positionenSetzen(id, [
      [9_496, 1_804],
      [0, 0],
      [0, 0],
      [10_561, 739],
    ]);
    await documents.bookDocument(actor, id);
    await documents.cancelDocument(actor, id, { reason: "Steuer falsch aufgeteilt", allocationIds: [] }, "2026-12-01");
    const neuId = await documents.reenterDocument(actor, id);
    await positionenSetzen(neuId, [
      [3_333, 633],
      [3_333, 633],
      [3_334, 633],
      [10_000, 700],
    ]);
    await documents.bookDocument(actor, neuId).catch(() => null);
    expect(await salden(neuId)).not.toEqual({ "1571": 739, "1576": 1_804, "1600": -22_600, "4210": 20_057 });
  }, 30_000);

  it("lässt nur eine anders gerundete Steuer durch: bei vier Positionen 4 Cent, nicht 5", async () => {
    await firma();
    const id = await auslesen(nebenkosten());
    const steuer = async (neunzehn: number, sieben: number) => {
      await sql`update document_amounts set tax = ${neunzehn} where document_id = ${id} and tax_rate = 1900`;
      await sql`update document_amounts set tax = ${sieben} where document_id = ${id} and tax_rate = 700`;
      return hinweise(id);
    };
    expect(await steuer(1_904, 696)).toEqual([]);
    expect(await steuer(1_905, 695)).toEqual([expect.stringMatching(/passt nicht zu den Kostenpositionen/)]);
  }, 30_000);

  it("ohne Positionen gespeichert: kein Hinweis zur Aufteilung", async () => {
    await firma();
    const id = await auslesen(antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]) }));
    const zeile = (taxRate: number, net: number, tax: number) => ({ taxRate, net, tax, vorsteuerAnteil: null, originalNet: null, originalTax: null });
    await unveraendertSpeichern(id, { positions: [], amounts: [zeile(1900, 10_000, 1_900), zeile(700, 10_000, 700)] });
    expect((await hinweise(id)).filter((h) => /Aufteilung|aufteilen/.test(h))).toEqual([]);
    await unveraendertSpeichern(id, { positions: [], amounts: [] });
    expect((await hinweise(id)).filter((h) => /Aufteilung|aufteilen/.test(h))).toEqual([]);
  }, 30_000);

  /** So stand der Entwurf bis v0.19.1 da: 226,00 € nach dem Verhältnis 100 : 100 neu verteilt, je Satz 113,00 € */
  async function verschieben(id: string) {
    await sql`update document_amounts set net = 9496, tax = 1804 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 10561, tax = 739 where document_id = ${id} and tax_rate = 700`;
    await sql`update documents set net = 20057, tax = 2543 where id = ${id}`;
  }

  const positionenSetzen = async (id: string, werte: [number, number][]) => {
    for (const [i, [net, tax]] of werte.entries())
      await sql`update document_splits set net = ${net}, tax = ${tax} where document_id = ${id} and position = ${i + 1}`;
  };

  const KOSTEN = zeilen(["19", "33.33"], ["19", "33.33"], ["19", "33.34"], ["7", "100.00"]);
  const nebenkosten = () => antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: KOSTEN });

  it.each([
    ["SKR03", { "1571": 700, "1576": 1_900, "1600": -22_600, "4210": 20_000 }],
    ["SKR04", { "1401": 700, "1406": 1_900, "3300": -22_600, "6310": 20_000 }],
  ] as const)(
    "Rat der Doku: stornieren und neu erfassen bucht richtig (%s)",
    async (rahmen, erwartet) => {
      await firma(rahmen);
      const id = await auslesen(nebenkosten());
      // Gebucht wie bis v0.19.1: Die Positionen tragen erst die verschobenen Beträge, sonst hielte die Probe an
      await verschieben(id);
      await positionenSetzen(id, [
        [9_496, 1_804],
        [0, 0],
        [0, 0],
        [10_561, 739],
      ]);
      await documents.bookDocument(actor, id);
      expect(Object.values(await salden(id)).toSorted((a, b) => a - b)).toEqual([-22_600, 739, 1_804, 20_057]);
      await documents.cancelDocument(actor, id, { reason: "Steuer falsch aufgeteilt", allocationIds: [] }, "2026-12-01");
      const neuId = await documents.reenterDocument(actor, id);
      await positionenSetzen(neuId, [
        [3_333, 633],
        [3_333, 633],
        [3_334, 633],
        [10_000, 700],
      ]);
      await expect(documents.bookDocument(actor, neuId)).rejects.toThrow(/passt nicht zu den Kostenpositionen/);
      await unveraendertSpeichern(neuId);
      await documents.bookDocument(actor, neuId);
      expect(await salden(neuId)).toEqual(erwartet);
    },
    30_000,
  );

  it("mit Vorauszahlung, Positionen sind der Saldo je Satz: ein alter Entwurf mit verschobener Steuer hält an", async () => {
    await firma();
    // Der Beleg nennt nur die Nachzahlung je Satz: 100,00 € + 19,01 € und 100,00 € + 7,00 €, zusammen 226,01 €; gezahlt 500,00 €
    const id = await auslesen(
      antwort("226.01", {
        betraege: betraege(["19", "100.00", "19.01"], ["7", "100.00", "7.00"]),
        abrechnung: { aufwand: "726.01", zahlungen: ["500.00"], saldo: "226.01" },
      }),
    );
    expect(await hinweise(id)).toEqual([]);
    // Bis v0.19.1 gespeichert: 226,01 € nach 100 : 100 neu verteilt, 113,00 € und 113,01 €
    await sql`update document_amounts set net = 9496, tax = 1804 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 10562, tax = 739 where document_id = ${id} and tax_rate = 700`;
    await sql`update documents set net = 20058, tax = 2543 where id = ${id}`;
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/passt nicht zu den Kostenpositionen/);
  }, 30_000);
});
