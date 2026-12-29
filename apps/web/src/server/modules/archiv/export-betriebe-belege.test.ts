import { ACCOUNTS, anteilInCent, EXPENSE_CATEGORIES, taxOf, type Kontenrahmen } from "@haben/core";
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dkbCsv } from "../bank/test-kontoauszug.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { mitKontierung, type KontierteEingabe } from "../belege/test-kontierung.ts";
import {
  actor,
  betriebDerKennung,
  cent,
  firma,
  jahresarchiv,
  kostenstellenAbschnitt,
  zeilen,
  type Archiv,
  ausgabenJeBetrieb,
  unterschied,
} from "./test-export-betriebe.ts";

/** Verrechnungen im Jahresarchiv (#3924, #4260). Nur die CSV-Dateien liefern Beträge und Betriebe für die Gegenrechnung. */
const JAHR = 2025;
const FAELLE = [
  { kontenrahmen: "SKR03", versteuerung: "ist" },
  { kontenrahmen: "SKR04", versteuerung: "soll" },
] as const;

async function beleg(nummer: string, datum: string, netto: number, angaben: Partial<KontierteEingabe>) {
  const documents = await import("../belege/index.ts");
  const { id } = await documents.uploadDocument(actor, {
    bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, ...new TextEncoder().encode(nummer)]),
    filename: `${nummer}.jpg`,
  });
  await documents.updateDocument(
    actor,
    id,
    mitKontierung({
      supplierName: "Stadtwerke Beispiel GmbH",
      supplierUstId: "",
      invoiceNumber: nummer,
      documentDate: datum,
      dueDate: null,
      category: "software",
      payment: "bank",
      note: "",
      amounts: [{ taxRate: 1900, net: netto, tax: taxOf(netto, 1900) }],
      ...angaben,
    }),
  );
  await documents.bookDocument(actor, id);
  return id;
}

async function zweiKostenstellen(sql: postgres.Sql, kr: Kontenrahmen, art: "ist" | "soll") {
  const { kost1Id, lehre } = await firma(sql, kr, art);
  const { createCostCenter } = await import("../kostenstellen/index.ts");
  const zweite = await createCostCenter(actor, { dimension: "kost1", code: "KURS", name: "Kurs", betriebId: lehre });
  return { kost1Id, zweite };
}

async function verrechne(documentId: string, counterDocumentId: string, amount = 11_900) {
  const { settleDocuments } = await import("../bank/index.ts");
  return settleDocuments(actor, { documentId, counterDocumentId, amount, date: "2025-12-15", note: "Aufrechnung" });
}

type Zeile = Record<string, string>;
const journal = (files: Archiv) => zeilen(files["buchungen/journal.csv"]);
const paar = (files: Archiv) => zeilen(files["belege/verrechnungen.csv"]);
const zeilenZumBeleg = (files: Archiv, v: Zeile) => journal(files).filter((z) => z.Quelle === "Beleg" && z["Quell-ID"] === v["Beleg-ID"]);
const verrechnungszeilen = (files: Archiv, v: Zeile) => journal(files).filter((z) => z.Quelle === "Verrechnung" && z["Quell-ID"] === v["Verrechnungs-ID"]);

/** Für die Fälle mit je einer Betriebsausgabe je Beleg. Das Vorzeichen steht am offenen Posten, beim Aufwand ist es umgekehrt. */
function belegeAusArchiv(files: Archiv, kr: Kontenrahmen, ursprung = files) {
  const je: Record<string, number> = {};
  for (const v of paar(files)) {
    const quelle = zeilenZumBeleg(files, v).length ? files : ursprung;
    const ausgaben = zeilenZumBeleg(quelle, v).filter((z) => z.Konto === EXPENSE_CATEGORIES.software[kr]);
    expect(ausgaben).toHaveLength(1);
    const name = betriebDerKennung(quelle, ausgaben[0]!.KOST1!)!;
    je[name] = (je[name] ?? 0) - cent(v.Betrag!);
  }
  return je;
}

describe.skipIf(!testDatabaseUrl)("Verrechnungen von Belegen je Betrieb (Postgres, #4260)", { timeout: 60_000 }, () => {
  let sql: postgres.Sql;
  let bank: typeof import("../bank/index.ts");
  beforeAll(async () => {
    sql = await setupTestDb();
    bank = await import("../bank/index.ts");
  }, 30_000);
  afterAll(async () => {
    await sql?.end();
  });

  it.each(FAELLE)(
    "$kontenrahmen, $versteuerung: Beleg gegen Gutschrift, über die Verrechnungs-ID zu beiden Belegen",
    async ({ kontenrahmen, versteuerung }) => {
      const { kost1Id } = await firma(sql, kontenrahmen, versteuerung);
      const rechnung = await beleg("V-1", "2025-12-02", 10_000, { kost1Id });
      const gutschrift = await beleg("V-2", "2025-12-03", -10_000, {});
      const vorher = await ausgabenJeBetrieb(JAHR);
      await verrechne(rechnung, gutschrift);
      const files = await jahresarchiv(JAHR);
      expect(kostenstellenAbschnitt(files)).toContain(
        "Verrechnungen zweier Eingangsbelege (Quelle „Verrechnung“, die Quell-ID ist die Verrechnungs-ID in belege/verrechnungen.csv, dort stehen Beleg-ID und Gegenbeleg-ID): am Tag der Verrechnung wie eine Zahlung auf beide Belege, dem Betrieb der KOST1 des jeweiligen Belegs, bei mehreren anteilig",
      );
      expect(paar(files)).toHaveLength(2);
      for (const v of paar(files)) {
        expect(v["Gegenbeleg-ID"]).toBe(v["Beleg-ID"] === rechnung ? gutschrift : rechnung);
        const buchungen = verrechnungszeilen(files, v);
        expect(buchungen.length).toBeGreaterThanOrEqual(2);
        for (const z of buchungen) expect(z.KOST1).toBe("");
      }
      const berechnet = belegeAusArchiv(files, kontenrahmen);
      expect(berechnet).toEqual({ Photovoltaik: 11_900, Beratung: -11_900 });
      expect(unterschied(vorher, await ausgabenJeBetrieb(JAHR))).toEqual(berechnet);
    },
  );

  it.each(FAELLE)(
    "$kontenrahmen, $versteuerung: Aufladung über die Zuordnungs-ID, zurückgegebener Aufwand ohne KOST1",
    async ({ kontenrahmen, versteuerung }) => {
      const { kost1Id } = await firma(sql, kontenrahmen, versteuerung);
      await bank.importStatement(actor, dkbCsv([["01.12.25", "Partner", "Guthaben aufladen", "-119,00"]]), null);
      const transactionId = (await sql<{ id: string }[]>`select id from bank_transactions`)[0]!.id;
      await bank.allocate(actor, { kind: "aufladung", transactionId, amount: -11_900, kategorie: { kategorie: "telefon", steuersatz: 0 } });
      const [guthaben] = await sql<{ id: string }[]>`select id from allocations where transaction_id=${transactionId}`;
      const documentId = await beleg("A-1", "2025-12-04", 10_000, { kost1Id });
      const vorher = await ausgabenJeBetrieb(JAHR);
      await bank.settleWithTopUp(actor, { documentId, allocationId: guthaben!.id, amount: 11_900, date: "2025-12-16" });
      const files = await jahresarchiv(JAHR);
      expect(kostenstellenAbschnitt(files)).toContain("Verbraucht ein Beleg eine Aufladung, zählt er ebenso nach seiner KOST1");
      expect(kostenstellenAbschnitt(files)).toContain(
        "Der Aufwand der Aufladung, den die Verrechnung zurückgibt, trägt keine KOST1 und zählt zum Betrieb für Buchungen ohne KOST1",
      );
      expect(paar(files)).toHaveLength(1);
      const [v] = paar(files);
      expect(v!.Gegenbeleg).toMatch(/^Aufladung/);
      expect(zeilen(files["bank/zuordnungen.csv"]).map((z) => z["Zuordnungs-ID"])).toContain(v!["Gegenbeleg-ID"]);
      const je = belegeAusArchiv(files, kontenrahmen);
      for (const z of verrechnungszeilen(files, v!)) {
        expect(z.KOST1).toBe("");
        if (z.Konto === ACCOUNTS[kontenrahmen].verbindlichkeiten) continue;
        const name = betriebDerKennung(files, z.KOST1!)!;
        je[name] = (je[name] ?? 0) + cent(z.Soll!) - cent(z.Haben!);
      }
      expect(je).toEqual({ Photovoltaik: 11_900, Beratung: -11_900 });
      expect(unterschied(vorher, await ausgabenJeBetrieb(JAHR))).toEqual(je);
    },
  );

  it("Aufhebung im Folgejahr: Die Gegenzeilen kehren beide Ausgaben erst am Tag der Aufhebung um", async () => {
    const { kost1Id } = await firma(sql, "SKR03", "ist");
    const { ids } = await verrechne(await beleg("S-1", "2025-12-01", 10_000, { kost1Id }), await beleg("S-2", "2025-12-02", -10_000, {}));
    const alt = await ausgabenJeBetrieb(2025);
    const vorher = await ausgabenJeBetrieb(2026);
    await bank.reverseSettlement(actor, ids[0]!, "2026-01-06", "Aufgehoben");
    const original = await jahresarchiv(2025);
    const storno = await jahresarchiv(2026);
    expect(paar(original)).toHaveLength(2);
    expect(paar(storno)).toHaveLength(2);
    for (const v of paar(storno)) {
      const ursprung = paar(original).find((z) => z["Verrechnungs-ID"] === v["Hebt auf"])!;
      expect(ursprung).toMatchObject({ Datum: "2025-12-15", "Beleg-ID": v["Beleg-ID"], "Hebt auf": "" });
      expect(v.Datum).toBe("2026-01-06");
      expect(cent(v.Betrag!)).toBe(-cent(ursprung.Betrag!));
    }
    expect(await ausgabenJeBetrieb(2025)).toEqual(alt);
    const delta = belegeAusArchiv(storno, "SKR03", original);
    expect(delta).toEqual({ Photovoltaik: -11_900, Beratung: 11_900 });
    expect(unterschied(vorher, await ausgabenJeBetrieb(2026))).toEqual(delta);
    expect(kostenstellenAbschnitt(storno)).toContain("Die Gegenzeile („Hebt auf“) wirkt mit umgekehrtem Vorzeichen am Tag der Aufhebung.");
  });

  it.each([
    { datum: "2024-12-21", reverseCharge: null, betrag: 11_900 },
    { datum: "2025-01-03", reverseCharge: "eu", betrag: 10_000 },
  ] as const)("Beleg vom $datum: Die Beleg-ID führt zur KOST1 im Journal von 2024", async ({ datum, reverseCharge, betrag }) => {
    const { kost1Id } = await firma(sql, "SKR04", "soll");
    const rechnung = await beleg("J-1", datum, 10_000, { kost1Id, reverseCharge, serviceFrom: "2024-12-21" });
    const vorher = await ausgabenJeBetrieb(2025);
    await verrechne(rechnung, await beleg("J-2", "2025-12-02", -10_000, { reverseCharge }), betrag);
    const alt = await jahresarchiv(2024);
    const neu = await jahresarchiv(2025);
    const v = paar(neu).find((z) => z["Beleg-ID"] === rechnung)!;
    expect(v.Beleg).toContain(datum);
    expect(zeilenZumBeleg(neu, v)).toEqual([]);
    expect(zeilenZumBeleg(alt, v).map((z) => z.KOST1)).toContain("PV");
    const delta = belegeAusArchiv(neu, "SKR04", alt);
    expect(delta).toEqual({ Photovoltaik: betrag, Beratung: -betrag });
    expect(unterschied(vorher, await ausgabenJeBetrieb(2025))).toEqual(delta);
    expect(kostenstellenAbschnitt(neu)).toContain(
      "Die KOST1 steht im Journal des Jahres, in dem Haben den Beleg gebucht hat. Das kann vor dem Belegjahr liegen.",
    );
  });

  it("Umbuchung der Vorsteuer bei späterer Leistung und Erstattung von Bezahltem trägt die jeweilige KOST1", async () => {
    const { kost1Id, zweite } = await zweiKostenstellen(sql, "SKR04", "soll");
    const rechnung = await beleg("U-1", "2025-12-01", 10_000, { kost1Id, serviceFrom: "2026-02-01" });
    const gegen = await beleg("U-2", "2025-12-02", -10_000, { kost1Id: zweite, erstattetBezahltes: true });
    const vorher = await ausgabenJeBetrieb(2025);
    await verrechne(rechnung, gegen);
    const files = await jahresarchiv(2025);
    const k = ACCOUNTS.SKR04;
    const ausgaben = belegeAusArchiv(files, "SKR04");
    for (const v of paar(files)) {
      const kostenstelle = v["Beleg-ID"] === rechnung ? "PV" : "KURS";
      const zeile = verrechnungszeilen(files, v);
      const betrag = kostenstelle === "PV" ? 1_900 : -1_900;
      for (const [konto, wert] of [
        [k.vorsteuer[1900], betrag],
        [k.vorsteuerNochNichtAbziehbar, -betrag],
      ] as const) {
        const umbuchung = zeile.filter((z) => z.Konto === konto);
        expect(umbuchung).toHaveLength(1);
        expect(umbuchung[0]!.KOST1).toBe(kostenstelle);
        expect(cent(umbuchung[0]!.Soll!) - cent(umbuchung[0]!.Haben!)).toBe(wert);
      }
    }
    expect(ausgaben).toEqual({ Photovoltaik: 11_900, Lehre: -11_900 });
    expect(unterschied(vorher, await ausgabenJeBetrieb(2025))).toEqual(ausgaben);
    expect(kostenstellenAbschnitt(files)).toContain(
      "Bucht die Verrechnung Vorsteuer vom Zwischenkonto um, tragen die Steuerzeilen die KOST1 des Belegs. Die Umbuchung zählt nicht noch einmal als Ausgabe.",
    );
  });

  it("Teilbetrag auf zwei KOST1 im Verhältnis 3 zu 1, auch bei gleicher Kennung in KOST2", async () => {
    const { kost1Id, zweite } = await zweiKostenstellen(sql, "SKR03", "ist");
    const { createCostCenter } = await import("../kostenstellen/index.ts");
    await createCostCenter(actor, { dimension: "kost2", code: "PV", name: "Standort" });
    const rechnung = await beleg("M-1", "2025-12-01", 20_000, {
      positions: [
        { category: "software", taxRate: 1900, net: 15_000, kost1Id },
        { category: "software", taxRate: 1900, net: 5_000, kost1Id: zweite },
      ],
    });
    const gegen = await beleg("M-2", "2025-12-02", -10_000, {});
    const vorher = await ausgabenJeBetrieb(2025);
    await verrechne(rechnung, gegen);
    const files = await jahresarchiv(2025);
    const v = paar(files).find((z) => z["Beleg-ID"] === rechnung)!;
    const kosten = zeilenZumBeleg(files, v).filter((z) => z.Konto === EXPENSE_CATEGORIES.software.SKR03);
    const anteile = Object.fromEntries(kosten.map((z) => [betriebDerKennung(files, z.KOST1!)!, cent(z.Soll!)]));
    expect(anteile).toEqual({ Photovoltaik: 15_000, Lehre: 5_000 });
    const betrag = -cent(v.Betrag!);
    expect(betrag).toBe(11_900);
    const pv = anteilInCent(betrag, 75);
    expect(unterschied(vorher, await ausgabenJeBetrieb(2025))).toEqual({ Photovoltaik: pv, Lehre: betrag - pv, Beratung: -betrag });
  });

  it.each(["Privatanteil", "Anlage"] as const)("Beleg mit %s: nur der als Ausgabe wirksame Teil", async (art) => {
    const { kost1Id } = await firma(sql, "SKR04", "soll");
    const angaben: Partial<KontierteEingabe> =
      art === "Privatanteil"
        ? { privateShare: 25 }
        : { category: "anlage", asset: { name: "Kamera", kind: "sonstiges", method: "linear", usefulLifeMonths: 60 } };
    const rechnung = await beleg("T-1", "2025-12-01", 200_000, { kost1Id, ...angaben });
    const gegen = await beleg("T-2", "2025-12-02", -200_000, {});
    const vorher = await ausgabenJeBetrieb(2025);
    await verrechne(rechnung, gegen, 238_000);
    const files = await jahresarchiv(2025);
    const v = paar(files).find((z) => z["Beleg-ID"] === rechnung)!;
    const k = ACCOUNTS.SKR04;
    const ausgaben = zeilenZumBeleg(files, v).filter((z) => z.Konto === EXPENSE_CATEGORIES.software.SKR04 || z.Konto === k.vorsteuer[1900]);
    const betrag = ausgaben.reduce((summe, z) => summe + cent(z.Soll!), 0);
    for (const z of ausgaben) expect(betriebDerKennung(files, z.KOST1!)).toBe("Photovoltaik");
    expect(betrag).toBe(art === "Privatanteil" ? 178_500 : 38_000);
    expect(unterschied(vorher, await ausgabenJeBetrieb(2025))).toEqual({ Photovoltaik: betrag, Beratung: cent(v.Betrag!) });
  });
});
