import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { toFields, type Extraction } from "./extraction-schema.ts";

/*
 * Probe der Aufteilung vor dem Buchen einer Abrechnung (#3698, `abrechnungAufteilungIssue`) und der Weg, den sie nennt:
 * speichern oder stornieren und neu erfassen. Dazu, was die Probe nicht durchlassen darf. Von Hand gerechnet, alle Beträge
 * erfunden.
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

const antwort = (brutto: string, mehr: Partial<Extraction>): Extraction => ({
  ...{ lieferant: "Beispiel Hausverwaltung", lieferantUstId: null, empfaenger: null, empfaengerUstId: null, rechnungsnummer: "AW-4" },
  ...{ belegdatum: "2026-11-04", faelligAm: null, waehrung: "EUR", istGutschrift: false, kategorie: "miete" as const, hinweis: null },
  ...{ betraege: [], brutto, positionen: null, abrechnung: { aufwand: brutto, zahlungen: [], saldo: brutto } },
  ...mehr,
});

describe.skipIf(!testDatabaseUrl)("Abrechnung: Probe der Aufteilung und Speichern danach (Postgres)", () => {
  let documents: typeof import("./index.ts");
  let extraction: typeof import("./extraction.ts");
  let sql: postgres.Sql;
  const actor = "abrechnung-probe-speichern-test";
  let seq = 0;

  beforeAll(async () => {
    sql = await setupTestDb();
    documents = await import("./index.ts");
    extraction = await import("./extraction.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  async function firma(rahmen: "SKR03" | "SKR04" = "SKR03", versteuerung: "ist" | "soll" = "ist", privat: Record<string, number> = {}) {
    await leeren(sql)`truncate document_cancellations, vat_returns, write_offs, allocations, cash_entries, asset_depreciations, assets,
      journal_lines, journal_entries, document_splits, document_amounts, documents, exchange_rates, year_closings, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland, versteuerung, kontenrahmen, kleinunternehmer, private_shares)
      values (1, 'Testfirma', 'Testweg 1', '93047', 'Regensburg', 'test@example.com', '198/113/10010', 'BY', ${versteuerung}, ${rahmen}, false, ${JSON.stringify(privat)}::text::jsonb)`;
  }
  async function auslesen(gelesen: Extraction) {
    seq++;
    vi.mocked(extraction.extractDocument).mockResolvedValueOnce({ extraction: gelesen, fields: toFields(gelesen) });
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 144, seq % 256]);
    return (await documents.uploadDocument(actor, { bytes, filename: `abrechnung-speichern-${seq}.jpg` })).id;
  }
  type Eingabe = Parameters<typeof documents.updateDocument>[2];
  /** Speichern ohne Änderung an den Beträgen: was die Maske aus dem geladenen Beleg schickt */
  async function speichern(id: string, mehr: Record<string, unknown> = {}) {
    const { document: d, positionen } = (await documents.getDocument(id))!;
    const eingabe = {
      ...{ supplierName: d.supplierName, supplierUstId: d.supplierUstId, invoiceNumber: d.invoiceNumber, documentDate: d.documentDate, dueDate: d.dueDate },
      ...{
        payment: "bank",
        note: "geprüft",
        reverseCharge: d.reverseCharge,
        currency: d.currency,
        exchangeRate: null,
        amounts: [],
        statedGross: d.statedGross,
      },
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

  // Der Aussteller rundet die Steuer je Zeile: 19 % auf 100,00 € druckt er mit 19,03 €, 7 % auf 100,00 € mit 7,00 €. Nichts
  // vorausgezahlt, 226,03 €. Derselbe Beleg steht in abrechnung-probe.test.ts („zwei Sätze ohne Kostenzeilen, Steuer 19,03 €“).
  const dreiCent = () => antwort("226.03", { betraege: betraege(["19", "100.00", "19.03"], ["7", "100.00", "7.00"]) });

  it.each([
    ["SKR03", "ist", "1571", "1576"],
    ["SKR04", "soll", "1401", "1406"],
  ] as const)(
    "Steuer 3 Cent anders gedruckt: Nach dem Speichern der Notiz trägt jeder Satz noch seine Steuer (%s, %s)",
    async (rahmen, art, sieben, neunzehn) => {
      await firma(rahmen, art);
      const id = await auslesen(dreiCent());
      await speichern(id);
      await documents.bookDocument(actor, id);
      const gebucht = await salden(id);
      // Der Beleg weist 19,03 € und 7,00 € aus; ein paar Cent Rundung sind erlaubt, mehr nicht
      expect({ sieben: Math.abs(gebucht[sieben]! - 700) <= 3, neunzehn: Math.abs(gebucht[neunzehn]! - 1_903) <= 3, gebucht }).toEqual({
        sieben: true,
        neunzehn: true,
        gebucht,
      });
    },
    30_000,
  );

  it("dasselbe mit 10.000,00 € je Satz: Es fehlen nicht 56,58 € Vorsteuer", async () => {
    await firma();
    const id = await auslesen(antwort("22600.03", { betraege: betraege(["19", "10000.00", "1900.03"], ["7", "10000.00", "700.00"]) }));
    await speichern(id);
    await documents.bookDocument(actor, id);
    const gebucht = await salden(id);
    expect(Math.abs(gebucht["1571"]! + gebucht["1576"]! - 260_003)).toBeLessThanOrEqual(3);
  }, 30_000);

  it("ein alter Entwurf dieses Belegs (113,01 € und 113,02 €) hält vor dem Buchen an", async () => {
    await firma();
    const id = await auslesen(dreiCent());
    // Gespeichert mit v0.19.1: 226,03 € nach 100 : 100 verteilt, die Positionen mit gerechneter Steuer
    await sql`update document_amounts set net = 9498, tax = 1804 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 10562, tax = 739 where document_id = ${id} and tax_rate = 700`;
    await sql`update documents set net = 20060, tax = 2543 where id = ${id}`;
    await sql`update document_splits set tax = 1900 where document_id = ${id} and tax_rate = 1900`;
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/passt nicht zu den Kostenpositionen/);
  }, 30_000);

  it("Rat der Doku: Storno, Neuerfassung und Speichern buchen für diesen Beleg die richtige Steuer", async () => {
    await firma();
    const id = await auslesen(dreiCent());
    await speichern(id);
    await documents.bookDocument(actor, id);
    await documents.cancelDocument(actor, id, { reason: "Steuer falsch aufgeteilt", allocationIds: [] }, "2026-12-01");
    const neuId = await documents.reenterDocument(actor, id);
    await speichern(neuId);
    await documents.bookDocument(actor, neuId);
    const gebucht = await salden(neuId);
    expect(Math.abs(gebucht["1571"]! - 700)).toBeLessThanOrEqual(3);
  }, 30_000);

  it.each([
    ["SKR03", "ist", { "1571": -777, "1576": 1_900, "1600": -2, "4210": -1_121 }],
    ["SKR04", "soll", { "1401": -777, "1406": 1_900, "3300": -2, "6310": -1_121 }],
  ] as const)(
    "heben sich 19 % und 7 % bis auf 2 Cent auf, bucht jeder Satz mit seinem Vorzeichen (%s, %s)",
    async (rahmen, art, erwartet) => {
      await firma(rahmen, art);
      // 119,00 € und −111,22 € − 7,76 € (je Zeile gerundet) = 0,02 €; Haben rechnet −7,79 € und kommt auf −0,01 €
      const id = await auslesen(antwort("0.02", { betraege: betraege(["19", "100.00", "19.00"], ["7", "-111.22", "-7.76"]) }));
      await speichern(id);
      expect(await hinweise(id)).toEqual([]);
      await documents.bookDocument(actor, id);
      expect(await salden(id)).toEqual(erwartet);
    },
    30_000,
  );

  it("fehlt eine Position über 0,50 €, bucht der Server ihren Betrag als Aufwand, nicht als Vorsteuer", async () => {
    await firma();
    // 19 %: 100,00 € und 0,42 €, Steuer 19,08 €; die Position über 0,42 € fehlt nach dem Bearbeiten
    const id = await auslesen(antwort("226.50", { betraege: betraege(["19", "100.42", "19.08"], ["7", "100.00", "7.00"]) }));
    const position = (taxRate: number) => ({ category: "miete", ownAccountId: null, taxRate, net: 10_000, tax: null, description: "", parentId: null });
    await speichern(id, { positions: [position(1900), position(700)] });
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ "1571": 700, "1576": 1_902, "1600": -22_650, "4210": 20_048 });
  }, 30_000);

  it("rundet der Beleg je Zeile ab, bleibt nach dem Speichern die gedruckte Steuer", async () => {
    await firma();
    // 110 × 0,97 € = 106,70 €, Steuer je Zeile 0,18 € statt 0,1843 €: 19,80 € statt 20,27 €
    const id = await auslesen(antwort("233.50", { betraege: betraege(["19", "106.70", "19.80"], ["7", "100.00", "7.00"]) }));
    await speichern(id);
    expect(await hinweise(id)).toEqual([]);
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ "1571": 700, "1576": 1_980, "1600": -23_350, "4210": 20_670 });
  }, 30_000);

  const NK = zeilen(["19", "33.33"], ["19", "33.33"], ["19", "33.34"], ["7", "100.00"]);
  /** 226,00 € nach 100 : 100 verteilt, je Satz 113,00 € (Stand v0.19.1); `v` dreht für Storno */
  async function verschieben(id: string, v: 1 | -1 = 1) {
    await sql`update document_amounts set net = ${v * 9_496}, tax = ${v * 1_804} where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = ${v * 10_561}, tax = ${v * 739} where document_id = ${id} and tax_rate = 700`;
    await sql`update documents set net = ${v * 20_057}, tax = ${v * 2_543} where id = ${id}`;
  }
  it("Storno-Abrechnung mit alter Aufteilung: hält an, nach dem Speichern bucht sie −19,00 € und −7,00 €", async () => {
    await firma("SKR04", "soll");
    const id = await auslesen(
      antwort("-226.00", {
        ...{
          betraege: betraege(["19", "-100.00", "-19.00"], ["7", "-100.00", "-7.00"]),
          positionen: zeilen(["19", "-33.33"], ["19", "-33.33"], ["19", "-33.34"], ["7", "-100.00"]),
        },
        abrechnung: { aufwand: "-226.00", zahlungen: [], saldo: "-226.00" },
      }),
    );
    expect(await hinweise(id)).toEqual([]);
    await verschieben(id, -1);
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/passt nicht zu den Kostenpositionen/);
    await speichern(id);
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ "1401": -700, "1406": -1_900, "3300": 22_600, "6310": -20_000 });
  }, 30_000);

  it("Privatanteil 33 %: alte Aufteilung hält an, nach dem Speichern trägt die Vorsteuer nur der betriebliche Teil", async () => {
    await firma("SKR03", "ist", { miete: 33 });
    const id = await auslesen(antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: NK }));
    expect(await hinweise(id)).toEqual([]);
    await verschieben(id);
    await expect(documents.bookDocument(actor, id)).rejects.toThrow(/passt nicht zu den Kostenpositionen/);
    await speichern(id);
    expect(await hinweise(id)).toEqual([]);
    await documents.bookDocument(actor, id);
    const g = await salden(id);
    // 67 % von 19,00 € = 12,73 €, von 7,00 € = 4,69 €
    expect([Math.abs(g["1576"]! - 1_273) <= 1, Math.abs(g["1571"]! - 469) <= 1, g["1600"]]).toEqual([true, true, -22_600]);
  }, 30_000);

  it("kleine Minus-Position mit Vorauszahlung, 2 Cent falsch verteilt, hält an (kein Spielraum beim Teilen)", async () => {
    await firma();
    // Kosten 19 %: 100,00 € und −0,05 €, 7 %: 80,00 €; 119,00 − 0,06 + 85,60 = 204,54 €, Nachzahlung 100,00 €.
    // Verhältnis 99,95 : 80,00: 55,54 € und 44,46 €, also 46,67 € + 8,87 € und 41,55 € + 2,91 €
    const id = await auslesen(
      antwort("100.00", {
        ...{ betraege: betraege(["19", "46.67", "8.87"], ["7", "41.55", "2.91"]), positionen: zeilen(["19", "99.95"], ["7", "80.00"]) },
        abrechnung: { aufwand: "204.54", zahlungen: ["104.54"], saldo: "100.00" },
      }),
    );
    const { document } = (await documents.getDocument(id))!;
    const position = (taxRate: number, net: number) => ({ category: "miete", ownAccountId: null, taxRate, net, tax: null, description: "", parentId: null });
    await speichern(id, { positions: [position(1900, 10_000), position(1900, -5), position(700, 8_000)], abrechnung: document.abrechnung });
    expect(await zeilenAm(id)).toEqual([
      [1900, 4_667, 887],
      [700, 4_155, 291],
    ]);
    expect(await hinweise(id)).toEqual([]);
    // Bis v0.19.1 zählten 100,05 : 80,00: 55,57 € und 44,43 €, also 46,70 € + 8,87 € und 41,52 € + 2,91 €
    await sql`update document_amounts set net = 4670, tax = 887 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 4152, tax = 291 where document_id = ${id} and tax_rate = 700`;
    expect(await hinweise(id)).toEqual([expect.stringMatching(/passt nicht zu den Kostenpositionen/)]);
  }, 30_000);

  it("§ 13b mit Plus- und Minus-Position: der richtige Nettobetrag hält nicht an", async () => {
    await firma();
    // 130,00 € − 14,56 € = 115,44 € ohne Umsatzsteuer, § 13b mit 19 % = 21,93 €
    const id = await auslesen(
      antwort("115.44", {
        ...{ lieferant: "Example Cloud Ltd", lieferantUstId: "IE1234567T", reverseCharge: "eu" as const },
        ...{ betraege: betraege(["0", "115.44", "0.00"]), positionen: zeilen(["0", "100.00"], ["0", "15.44"]) },
      }),
    );
    // Die Auslesung kennt keine Minus-Zeile, deshalb von Hand am Entwurf
    await sql`update document_splits set net = 13000, tax = 2470 where document_id = ${id} and position = 1`;
    await sql`update document_splits set net = -1456, tax = -277 where document_id = ${id} and position = 2`;
    expect(await zeilenAm(id)).toEqual([[1900, 11_544, 2_193]]);
    expect((await hinweise(id)).filter((h) => /Aufteilung|aufteilen/.test(h))).toEqual([]);
  }, 30_000);

  it("Minus-Position ohne Vorauszahlung, Steuer je Zeile gerundet: der alte Entwurf ist richtig und bucht", async () => {
    await firma();
    // 19 %: 33,33 + 33,33 + 33,34 − 20,00 = 80,00 €, Steuer je Zeile 6,33 + 6,33 + 6,33 − 3,80 = 15,19 €; 7 %: 200,00 € + 14,00 €
    const id = await auslesen(antwort("309.19", { betraege: betraege(["19", "80.00", "15.19"], ["7", "200.00", "14.00"]) }));
    const position = (taxRate: number, net: number) => ({ category: "miete", ownAccountId: null, taxRate, net, tax: null, description: "", parentId: null });
    await speichern(id, { positions: [position(1900, 3_333), position(1900, 3_333), position(1900, 3_334), position(1900, -2_000), position(700, 20_000)] });
    // v0.19.1 speicherte die Summe der Zeilen: 15,19 € und 14,00 €
    await sql`update document_amounts set net = 8000, tax = 1519 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 20000, tax = 1400 where document_id = ${id} and tax_rate = 700`;
    expect(await hinweise(id)).toEqual([]);
    await documents.bookDocument(actor, id);
    expect(await salden(id)).toEqual({ "1571": 1_400, "1576": 1_519, "1600": -30_919, "4210": 28_000 });
  }, 30_000);

  it("drei Sätze, 0 % stimmt, 19 % und 7 % verschoben: hält an", async () => {
    await firma();
    const id = await auslesen(
      antwort("276.00", {
        betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"], ["0", "50.00", "0.00"]),
        positionen: zeilen(["19", "100.00"], ["7", "100.00"], ["0", "50.00"]),
      }),
    );
    expect(await hinweise(id)).toEqual([]);
    await sql`update document_amounts set net = 9496, tax = 1804 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 10561, tax = 739 where document_id = ${id} and tax_rate = 700`;
    expect(await hinweise(id)).toContainEqual(expect.stringMatching(/passt nicht zu den Kostenpositionen/));
  }, 30_000);

  it("dieselben Beträge an einem anderen Satz als die Positionen: hält an", async () => {
    await firma();
    const id = await auslesen(antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: NK }));
    await sql`update document_amounts set tax_rate = 1600 where document_id = ${id} and tax_rate = 1900`;
    expect(await hinweise(id)).toContainEqual(expect.stringMatching(/passt nicht zu den Kostenpositionen/));
  }, 30_000);

  it("eine Zeile mit Steuer ohne Netto zählt mit: hält an", async () => {
    await firma();
    const id = await auslesen(antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: NK }));
    await sql`insert into document_amounts (document_id, tax_rate, net, tax) values (${id}, 0, 0, 500)`;
    expect(await hinweise(id)).toContainEqual(expect.stringMatching(/passt nicht zu den Kostenpositionen/));
  }, 30_000);

  it("ein Satz fehlt in den Beträgen ganz, die übrigen passen: hält an", async () => {
    await firma();
    const id = await auslesen(antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: NK }));
    await sql`delete from document_amounts where document_id = ${id} and tax_rate = 700`;
    expect(await hinweise(id)).toContainEqual(expect.stringMatching(/passt nicht zu den Kostenpositionen/));
  }, 30_000);

  it("ein Satz steht nur in den Beträgen, die übrigen passen: hält an", async () => {
    await firma();
    const id = await auslesen(antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: NK }));
    await sql`insert into document_amounts (document_id, tax_rate, net, tax) values (${id}, 0, 5000, 0)`;
    expect(await hinweise(id)).toContainEqual(expect.stringMatching(/passt nicht zu den Kostenpositionen/));
  }, 30_000);

  it("Netto verschoben, Steuer passt: hält an", async () => {
    await firma();
    const id = await auslesen(antwort("226.00", { betraege: betraege(["19", "100.00", "19.00"], ["7", "100.00", "7.00"]), positionen: NK }));
    await sql`update document_amounts set net = 9900 where document_id = ${id} and tax_rate = 1900`;
    await sql`update document_amounts set net = 10100 where document_id = ${id} and tax_rate = 700`;
    expect(await hinweise(id)).toContainEqual(expect.stringMatching(/passt nicht zu den Kostenpositionen/));
  }, 30_000);
});
