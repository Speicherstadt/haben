import { describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../test-db.ts";
import { kost1Korrektur, type Fall, type Kost1, type Position } from "./test-kost1-korrektur.ts";
import { actor, umgebung } from "./test-korrektur-ausbuchung.ts";

/*
 * Kz 43 und 48 je Betrieb (#4266): Storniert der Nutzer eine bezahlte steuerfreie Rechnung über „PV“ 200,00 € und „LEHRE“
 * 100,00 €, storniert Haben ihre Korrekturen mit. Beide Stornos mindern oder erhöhen die Kennzahl erst mit der Zahlung,
 * jedes bei den Kostenstellen seiner Positionen. Erwartete Werte von Hand aus den Beträgen der Belege, in Cent je Monat von
 * September bis Dezember, dazu die Voranmeldung als Gegenprobe.
 */

type Beleg = "Rechnung" | "Korrektur 1" | "Korrektur 2" | "Storno der Rechnung" | "Storno der Korrektur 1" | "Storno der Korrektur 2" | "Storno der Anzahlung";
type Schritt =
  | { zahlung: Beleg; betrag: number; tag: string }
  | { verrechnung: Beleg; betrag: number; tag: string }
  | { korrektur: Position[]; tag: string }
  | { storno: string }
  | { stornoDerAnzahlung: string }
  | { neueSchlussrechnung: string; leistung?: string; storniertAm?: string };
/** Je Gruppe September bis Dezember 2026 */
type JeMonat = [number, number, number, number];
type Erwartet = { PV: JeMonat; LEHRE: JeMonat; "Ohne KOST1"?: JeMonat };

const frei = (netto: number, kost1?: Kost1): Position => ({ netto, satz: 0, ...(kost1 && { kost1 }) });
const zahlung = (tag: string, beleg: Beleg, betrag: number): Schritt => ({ zahlung: beleg, betrag, tag });
const korrektur = (tag: string, ...positionen: Position[]): Schritt => ({ korrektur: positionen, tag });
const STORNO: Schritt = { storno: "2026-10-10" };

const SKR03_IST: Fall = { kontenrahmen: "SKR03", versteuerung: "ist", leistung: null };
const SKR03_SOLL: Fall = { kontenrahmen: "SKR03", versteuerung: "soll", leistung: null };
const SKR04_IST: Fall = { kontenrahmen: "SKR04", versteuerung: "ist", leistung: "2026-09-01" };
const SKR04_SOLL: Fall = { kontenrahmen: "SKR04", versteuerung: "soll", leistung: "2026-09-01" };

/** Der Fall aus dem Issue bis zum Storno: bezahlt, „LEHRE“ −50,00 € korrigiert und erstattet */
const KORRIGIERT_UND_STORNIERT: Schritt[] = [
  zahlung("2026-09-05", "Rechnung", 30_000),
  korrektur("2026-09-10", frei(-5_000, "LEHRE")),
  zahlung("2026-09-15", "Korrektur 1", -5_000),
  STORNO,
];
/** Nur 270,00 € bezahlt: Von der Korrektur sind 20,00 € zu erstatten, der Rest mindert die offene Forderung */
const NICHT_VOLL_BEZAHLT: Schritt[] = [
  zahlung("2026-09-05", "Rechnung", 27_000),
  korrektur("2026-09-10", frei(-5_000, "LEHRE")),
  zahlung("2026-09-12", "Korrektur 1", -2_000),
  STORNO,
  zahlung("2026-11-05", "Storno der Korrektur 1", 2_000),
];

describe.skipIf(!testDatabaseUrl)("Kz 43 und 48 je Betrieb nach Storno und Korrektur (Postgres)", () => {
  const u = umgebung();
  const { firma, beleg, zahle, verrechne } = kost1Korrektur(u);

  /** `anzahlung`: vorab berechnet, im August bezahlt und von der Rechnung abgezogen */
  async function pruefe(
    fall: Fall,
    schritte: Schritt[],
    erwartet: Erwartet,
    { kennzahl = "kz48", anzahlung }: { kennzahl?: "kz43" | "kz48"; anzahlung?: number } = {},
  ) {
    await firma(fall);
    const steuerfrei =
      kennzahl === "kz48"
        ? ({ taxTreatment: "steuerfrei", exemptionReason: "Steuerfrei nach § 4 Nr. 14 UStG" } as const)
        : ({ taxTreatment: "steuerfrei_vorsteuer", exemptionReason: "Steuerfrei nach § 4 Nr. 3 UStG" } as const);
    const abzug: string[] = [];
    if (anzahlung) {
      abzug.push(await beleg([frei(anzahlung)], "2026-08-20", undefined, { ...steuerfrei, variant: "abschlag", advanceType: "anzahlung", serviceFrom: null }));
      await zahle(abzug[0]!, anzahlung, "2026-08-25");
    }
    const art = anzahlung ? ({ ...steuerfrei, variant: "schluss", deducts: abzug } as const) : steuerfrei;
    const rechnung = await beleg([frei(20_000, "PV"), frei(10_000, "LEHRE")], "2026-09-01", undefined, art);
    const ids = new Map<Beleg, string>([["Rechnung", rechnung]]);
    const korrekturen: string[] = [];
    for (const s of schritte) {
      if ("zahlung" in s) await zahle(ids.get(s.zahlung)!, s.betrag, s.tag);
      else if ("verrechnung" in s) await verrechne(rechnung, ids.get(s.verrechnung)!, s.betrag, s.tag);
      else if ("korrektur" in s) {
        korrekturen.push(await beleg(s.korrektur, s.tag, rechnung, steuerfrei));
        ids.set(`Korrektur ${korrekturen.length}` as Beleg, korrekturen.at(-1)!);
      } else if ("neueSchlussrechnung" in s) {
        const angaben = { ...art, serviceFrom: s.leistung ?? s.neueSchlussrechnung };
        const neu = await beleg([frei(20_000, "PV"), frei(10_000, "LEHRE")], s.neueSchlussrechnung, undefined, angaben);
        if (s.storniertAm) await u.invoices.cancelInvoice(actor, neu, s.storniertAm);
      } else if ("stornoDerAnzahlung" in s) ids.set("Storno der Anzahlung", (await u.invoices.cancelInvoice(actor, abzug[0]!, s.stornoDerAnzahlung)).id);
      else {
        ids.set("Storno der Rechnung", (await u.invoices.cancelInvoice(actor, rechnung, s.storno)).id);
        for (const [i, id] of korrekturen.entries()) {
          const [storno] = await u.sql<{ id: string }[]>`select id from invoices where corrects_id = ${id}`;
          ids.set(`Storno der Korrektur ${i + 1}` as Beleg, storno!.id);
        }
      }
    }
    const nichts: JeMonat = [0, 0, 0, 0];
    const alle = { "Ohne KOST1": nichts, ...erwartet };
    expect(await jeMonat(kennzahl)).toEqual({ ...alle, Voranmeldung: nichts.map((_, m) => alle.PV[m]! + alle.LEHRE[m]! + alle["Ohne KOST1"][m]!) });
  }

  async function jeMonat(kennzahl: "kz43" | "kz48") {
    const { betriebeUmsatzsteuer } = await import("./betriebe-umsatzsteuer.ts");
    const { computeVatFigures } = await import("../umsatzsteuer/index.ts");
    const stand: Record<string, number[]> = {};
    const dazu = (name: string, betrag: number) => {
      stand[name] = [...(stand[name] ?? []), betrag];
    };
    for (const month of [9, 10, 11, 12]) {
      for (const { name, kennzahlen } of (await betriebeUmsatzsteuer({ year: 2026, month }))!.gruppen) dazu(name, kennzahlen[kennzahl]);
      dazu("Voranmeldung", (await computeVatFigures({ year: 2026, month }))[kennzahl]);
    }
    return stand;
  }

  describe.each([SKR03_IST, SKR04_SOLL])("$kontenrahmen $versteuerung, Leistung $leistung: Korrektur der „LEHRE“ erstattet, dann Storno", (fall) => {
    it("beide Stornos am selben Tag ausgeglichen: jeder Betrieb mindert um seinen Rest", () =>
      pruefe(
        fall,
        [...KORRIGIERT_UND_STORNIERT, zahlung("2026-11-10", "Storno der Rechnung", -30_000), zahlung("2026-11-10", "Storno der Korrektur 1", 5_000)],
        { PV: [20_000, 0, -20_000, 0], LEHRE: [5_000, 0, -5_000, 0] },
      ));

    it("zuerst zahlt der Kunde das Storno der Korrektur: Es erhöht nur „LEHRE“", () =>
      pruefe(
        fall,
        [...KORRIGIERT_UND_STORNIERT, zahlung("2026-11-10", "Storno der Korrektur 1", 5_000), zahlung("2026-12-12", "Storno der Rechnung", -30_000)],
        { PV: [20_000, 0, 0, -20_000], LEHRE: [5_000, 0, 5_000, -10_000] },
      ));

    it("zuerst geht die Rechnung zurück: Die Minderung endet bei dem, was noch steht", () =>
      pruefe(
        fall,
        [...KORRIGIERT_UND_STORNIERT, zahlung("2026-11-12", "Storno der Rechnung", -30_000), zahlung("2026-12-10", "Storno der Korrektur 1", 5_000)],
        { PV: [20_000, 0, -20_000, 0], LEHRE: [5_000, 0, -5_000, 0] },
      ));
  });

  it("Kz 43 (steuerfrei mit Vorsteuerabzug) teilt genauso", () =>
    pruefe(
      SKR04_SOLL,
      [...KORRIGIERT_UND_STORNIERT, zahlung("2026-11-10", "Storno der Rechnung", -30_000), zahlung("2026-11-10", "Storno der Korrektur 1", 5_000)],
      { PV: [20_000, 0, -20_000, 0], LEHRE: [5_000, 0, -5_000, 0] },
      { kennzahl: "kz43" },
    ));

  it("zwei Korrekturen erstattet, dann Storno: Jede Zahlung zählt bei der Kostenstelle ihres Belegs", () =>
    pruefe(
      SKR03_SOLL,
      [
        zahlung("2026-09-05", "Rechnung", 30_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        korrektur("2026-09-11", frei(-3_000, "PV")),
        zahlung("2026-09-12", "Korrektur 1", -5_000),
        zahlung("2026-09-12", "Korrektur 2", -3_000),
        STORNO,
        zahlung("2026-11-05", "Storno der Korrektur 2", 3_000),
        zahlung("2026-12-05", "Storno der Rechnung", -30_000),
        zahlung("2026-12-07", "Storno der Korrektur 1", 5_000),
      ],
      { PV: [17_000, 0, 3_000, -20_000], LEHRE: [5_000, 0, 0, -5_000] },
    ));

  it("Korrektur mit Position ohne KOST1 (−80,00 € „LEHRE“, +30,00 € ohne): Ihr Storno kehrt beide um", () =>
    pruefe(
      SKR04_IST,
      [
        zahlung("2026-09-05", "Rechnung", 30_000),
        korrektur("2026-09-10", frei(-8_000, "LEHRE"), frei(3_000)),
        zahlung("2026-09-12", "Korrektur 1", -5_000),
        STORNO,
        zahlung("2026-11-05", "Storno der Korrektur 1", 5_000),
        zahlung("2026-12-05", "Storno der Rechnung", -30_000),
      ],
      { PV: [20_000, 0, 0, -20_000], LEHRE: [2_000, 0, 8_000, -10_000], "Ohne KOST1": [3_000, 0, -3_000, 0] },
    ));

  it("Korrektur der „LEHRE“ am Tag erstattet, an dem die der „PV“ entsteht: „PV“ mindert erst mit ihrer Rückzahlung", () =>
    pruefe(
      SKR03_IST,
      [
        zahlung("2026-09-05", "Rechnung", 30_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        korrektur("2026-10-05", frei(-2_000, "PV")),
        zahlung("2026-10-05", "Korrektur 1", -5_000),
        zahlung("2026-11-05", "Korrektur 2", -2_000),
      ],
      { PV: [20_000, 0, -2_000, 0], LEHRE: [10_000, -5_000, 0, 0] },
    ));

  it("Storno in drei gleichen Raten: Am Ende bleibt kein Cent stehen", () =>
    pruefe(
      SKR04_SOLL,
      [zahlung("2026-09-05", "Rechnung", 30_000), STORNO, ...["05", "06", "07"].map((tag) => zahlung(`2026-11-${tag}`, "Storno der Rechnung", -10_000))],
      { PV: [20_000, 0, -20_000, 0], LEHRE: [10_000, 0, -10_000, 0] },
    ));

  it("Schlussrechnung nach Anzahlung (150,00 €): Das Storno teilt, was noch gehalten wird, wie die Rechnung", () =>
    pruefe(
      SKR04_IST,
      [
        zahlung("2026-09-05", "Rechnung", 15_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        zahlung("2026-09-15", "Korrektur 1", -5_000),
        STORNO,
        zahlung("2026-11-10", "Storno der Rechnung", -15_000),
      ],
      { PV: [20_000, 0, -10_000, 0], LEHRE: [5_000, 0, -5_000, 0] },
      { anzahlung: 15_000 },
    ));

  describe.each([SKR03_IST, SKR04_SOLL])("$kontenrahmen $versteuerung: Rechnung nicht voll bezahlt, Korrektur der „LEHRE“ erstattet, dann Storno", (fall) => {
    it("zuerst zahlt der Kunde das Storno der Korrektur: Es erhöht nur „LEHRE“", () =>
      pruefe(fall, [...NICHT_VOLL_BEZAHLT, zahlung("2026-12-05", "Storno der Rechnung", -27_000)], {
        PV: [20_000, 0, 0, -20_000],
        LEHRE: [5_000, 0, 2_000, -7_000],
      }));

    it("am selben Tag die erste Rate der Rechnung zurück: Jede Zahlung zählt bei ihrem Beleg", () =>
      pruefe(fall, [...NICHT_VOLL_BEZAHLT, zahlung("2026-11-05", "Storno der Rechnung", -13_500), zahlung("2026-12-05", "Storno der Rechnung", -13_500)], {
        PV: [20_000, 0, -9_000, -11_000],
        LEHRE: [5_000, 0, -2_500, -2_500],
      }));
  });

  // Bezahlt sind 250,00 €, genau die korrigierte Rechnung: Das Storno mindert erst mit der Rückzahlung (UStAE 17.1 Abs. 8 Satz 5)
  it("offener Rest so hoch wie die Korrektur, 250,00 € bezahlt: Das Storno mindert erst mit der Rückzahlung", () =>
    pruefe(
      SKR03_IST,
      [
        zahlung("2026-09-05", "Rechnung", 25_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        STORNO,
        zahlung("2026-11-05", "Storno der Rechnung", -25_000),
      ],
      { PV: [20_000, 0, -20_000, 0], LEHRE: [5_000, 0, -5_000, 0] },
    ));

  it.each([SKR03_IST, SKR04_SOLL])("dasselbe mit 150,00 € Anzahlung, $kontenrahmen $versteuerung: Das Storno allein ändert nichts", (fall) =>
    pruefe(
      fall,
      [zahlung("2026-09-05", "Rechnung", 10_000), korrektur("2026-09-10", frei(-5_000, "LEHRE")), STORNO],
      { PV: [20_000, 0, 0, 0], LEHRE: [5_000, 0, 0, 0] },
      { anzahlung: 15_000 },
    ),
  );

  // Von Hand: Im November hält Haben 270,00 €. Alle Belege nennen „PV“ und „LEHRE“ im Verhältnis 2 : 1
  it("270,00 € bezahlt, ganz korrigiert, 300,00 € erstattet, Storno, der Kunde zahlt sie zurück: Jeder Betrieb trägt seinen Teil", () =>
    pruefe(
      SKR03_IST,
      [
        zahlung("2026-09-05", "Rechnung", 27_000),
        korrektur("2026-09-10", frei(-20_000, "PV"), frei(-10_000, "LEHRE")),
        zahlung("2026-09-12", "Korrektur 1", -30_000),
        STORNO,
        zahlung("2026-11-05", "Storno der Korrektur 1", 30_000),
        zahlung("2026-12-05", "Storno der Rechnung", -27_000),
      ],
      { PV: [0, 0, 18_000, -18_000], LEHRE: [0, 0, 9_000, -9_000] },
    ));

  // Die neue Schlussrechnung (200,00 € und 100,00 €) zieht die Anzahlung wieder ab. Ab da fehlt sie im Storno der alten, das sich
  // wie die Rechnung teilt: 150,00 € weniger gehalten sind 100,00 € und 50,00 €
  it.each([
    { fall: SKR03_IST, erstattet: 5_000, PV: [20_000, 0, 10_000, -10_000], LEHRE: [5_000, 0, 10_000, -5_000] },
    { fall: SKR04_SOLL, erstattet: 0, PV: [20_000, 0, 10_000, -10_000], LEHRE: [10_000, 0, 5_000, -5_000] },
  ] as const)("neue Schlussrechnung mit derselben Anzahlung nach dem Storno, auf die Korrektur $erstattet Cent erstattet", ({ fall, erstattet, PV, LEHRE }) =>
    pruefe(
      fall,
      [
        zahlung("2026-09-05", "Rechnung", 15_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        ...(erstattet ? [zahlung("2026-09-12", "Korrektur 1", -erstattet)] : []),
        STORNO,
        { neueSchlussrechnung: "2026-11-01" },
        ...(erstattet ? [zahlung("2026-11-15", "Storno der Korrektur 1", erstattet)] : []),
        zahlung("2026-12-10", "Storno der Rechnung", -15_000),
      ],
      { PV: [...PV], LEHRE: [...LEHRE] },
      { anzahlung: 15_000 },
    ),
  );

  // Bis zur ersten neuen Schlussrechnung hält Haben die Anzahlung, danach zählt sie dort. Die zweite ändert daran nichts
  it("neue Schlussrechnung mit derselben Anzahlung, wieder storniert, danach eine zweite: Es zählt die erste", () =>
    pruefe(
      SKR03_IST,
      [
        zahlung("2026-09-05", "Rechnung", 15_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        zahlung("2026-09-12", "Korrektur 1", -5_000),
        STORNO,
        { neueSchlussrechnung: "2026-11-01", storniertAm: "2026-11-20" },
        { neueSchlussrechnung: "2026-12-01" },
        zahlung("2026-12-05", "Storno der Korrektur 1", 5_000),
        zahlung("2026-12-10", "Storno der Rechnung", -15_000),
      ],
      { PV: [20_000, 0, 0, 0], LEHRE: [5_000, 0, 0, 5_000] },
      { anzahlung: 15_000 },
    ));

  // Ende September gibt es nur die Korrektur der „LEHRE“. Die neue Schlussrechnung zählt mit 200,00 € und 100,00 €, auf die alte sind
  // ohne die Anzahlung 210,00 € bezahlt. Mit dem Storno sind davon 140,00 € und 70,00 € zu erstatten
  it.each([
    { fall: SKR03_IST, betrag: 9_000 },
    { fall: SKR04_SOLL, betrag: 10_000 },
  ])(
    "neue Schlussrechnung mit Leistung vor dem Storno, Korrektur der „LEHRE“ über $betrag Cent offen: „PV“ ändert sich erst mit dem Storno",
    ({ fall, betrag }) =>
      pruefe(
        fall,
        [
          zahlung("2026-09-05", "Rechnung", 21_000),
          korrektur("2026-09-10", frei(-betrag, "LEHRE")),
          STORNO,
          { neueSchlussrechnung: "2026-10-12", leistung: "2026-09-01" },
          zahlung("2026-12-10", "Storno der Rechnung", -21_000),
        ],
        { PV: [40_000, -6_000, 0, -14_000], LEHRE: [11_000, 6_000, 0, -7_000] },
        { anzahlung: 9_000 },
      ),
  );

  // Das Storno der Rechnung nimmt die ganzen 300,00 € zurück. Die Anzahlung ist ein Teil davon und teilt sich wie sie
  it.each([
    { fall: SKR04_IST, erstattet: 5_000, LEHRE: [5_000, 0, -5_000, 0] },
    { fall: SKR03_SOLL, erstattet: 0, LEHRE: [10_000, 0, -5_000, -5_000] },
  ] as const)("Anzahlung auch storniert und vor der Rechnung erstattet, auf die Korrektur $erstattet Cent erstattet", ({ fall, erstattet, LEHRE }) =>
    pruefe(
      fall,
      [
        zahlung("2026-09-05", "Rechnung", 15_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        ...(erstattet ? [zahlung("2026-09-12", "Korrektur 1", -erstattet)] : []),
        STORNO,
        { stornoDerAnzahlung: "2026-10-11" },
        zahlung("2026-11-10", "Storno der Anzahlung", -15_000),
        ...(erstattet ? [zahlung("2026-12-01", "Storno der Korrektur 1", erstattet)] : []),
        zahlung("2026-12-10", "Storno der Rechnung", -15_000),
      ],
      { PV: [20_000, 0, -10_000, -10_000], LEHRE: [...LEHRE] },
      { anzahlung: 15_000 },
    ),
  );

  // 28.09. erstattet, Korrektur vom 02.10. Bezahlt 270,00 €: Die offenen 30,00 € gehen von der Korrektur der „PV“ ab
  it.each([
    { bezahlt: 30_000, PV: 20_000 },
    { bezahlt: 27_000, PV: 17_000 },
  ])("Korrektur der „LEHRE“ schon vor ihrem Datum erstattet, die der „PV“ noch offen, $bezahlt Cent bezahlt: Es mindert nur „LEHRE“", ({ bezahlt, PV }) =>
    pruefe(
      SKR04_SOLL,
      [
        zahlung("2026-09-05", "Rechnung", bezahlt),
        korrektur("2026-09-06", frei(-8_000, "PV")),
        korrektur("2026-10-02", frei(-5_000, "LEHRE")),
        zahlung("2026-09-28", "Korrektur 2", -5_000),
      ],
      { PV: [PV, 0, 0, 0], LEHRE: [5_000, 0, 0, 0] },
    ),
  );

  it("Korrektur vor ihrem Datum erstattet, sonst keine: Sie mindert erst an ihrem Tag, bei ihrer Kostenstelle", () =>
    pruefe(
      SKR03_SOLL,
      [zahlung("2026-09-05", "Rechnung", 30_000), korrektur("2026-10-02", frei(-5_000, "LEHRE")), zahlung("2026-09-28", "Korrektur 1", -5_000)],
      { PV: [20_000, 0, 0, 0], LEHRE: [10_000, -5_000, 0, 0] },
    ));

  // Ende September sind 220,00 € bezahlt und 250,00 € berechnet, gehalten wird nichts. Mit der Korrektur der „PV“ sind es 20,00 € der „LEHRE“
  it("zwei Korrekturen, die jüngere vor ihrem Datum erstattet, zusammen mehr als überzahlt: Bis dahin wird bei keinem Betrieb etwas gehalten", () =>
    pruefe(
      SKR03_IST,
      [
        zahlung("2026-09-05", "Rechnung", 30_000),
        korrektur("2026-09-06", frei(-5_000, "LEHRE")),
        zahlung("2026-09-07", "Korrektur 1", -3_000),
        korrektur("2026-10-02", frei(-5_000, "PV")),
        zahlung("2026-09-28", "Korrektur 2", -5_000),
      ],
      { PV: [20_000, -5_000, 0, 0], LEHRE: [5_000, 2_000, 0, 0] },
    ));

  // Die Verrechnung deckt den offenen Rest mit der Korrektur der „PV“, zu erstatten bleiben 40,00 € der „LEHRE“
  it("nicht voll bezahlt, jüngere Korrektur verrechnet: Danach zählt die Rückzahlung allein bei der älteren", () =>
    pruefe(
      SKR03_SOLL,
      [
        zahlung("2026-09-05", "Rechnung", 27_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        korrektur("2026-09-11", frei(-2_000, "PV")),
        { verrechnung: "Korrektur 2", betrag: 2_000, tag: "2026-10-05" },
        zahlung("2026-11-05", "Korrektur 1", -4_000),
      ],
      { PV: [20_000, -2_000, 0, 0], LEHRE: [7_000, 2_000, -4_000, 0] },
    ));

  it("nicht voll bezahlt, zwei Korrekturen vom selben Tag: Der offene Rest geht von der zuerst festgeschriebenen ab", () =>
    pruefe(
      SKR03_IST,
      [zahlung("2026-09-05", "Rechnung", 27_000), korrektur("2026-09-10", frei(-5_000, "LEHRE")), korrektur("2026-09-10", frei(-5_000, "PV"))],
      { PV: [20_000, 0, 0, 0], LEHRE: [7_000, 0, 0, 0] },
    ));

  // Von Hand: Nach dem Storno sind 60,00 € zu erstatten, sie verteilen sich wie die korrigierte Rechnung (200 : 50)
  it("nur 60,00 € bezahlt, Korrektur nie erstattet, dann Storno: Der Rest teilt sich wie die korrigierte Rechnung", () =>
    pruefe(
      SKR04_SOLL,
      [zahlung("2026-09-05", "Rechnung", 6_000), korrektur("2026-09-10", frei(-5_000, "LEHRE")), STORNO, zahlung("2026-11-05", "Storno der Rechnung", -6_000)],
      { PV: [20_000, -15_200, -4_800, 0], LEHRE: [5_000, -3_800, -1_200, 0] },
    ));

  it("Korrektur der „LEHRE“ am Tag erstattet, an dem eine gleich hohe der „PV“ entsteht: Jede zählt in ihrem Monat", () =>
    pruefe(
      SKR03_SOLL,
      [
        zahlung("2026-09-05", "Rechnung", 30_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        korrektur("2026-10-05", frei(-5_000, "PV")),
        zahlung("2026-10-05", "Korrektur 1", -5_000),
        zahlung("2026-11-05", "Korrektur 2", -5_000),
      ],
      { PV: [20_000, 0, -5_000, 0], LEHRE: [10_000, -5_000, 0, 0] },
    ));

  it("nicht voll bezahlt, zweite Korrektur am Tag der ersten Erstattung: Der offene Rest geht von der ältesten Korrektur ab", () =>
    pruefe(
      SKR03_IST,
      [
        zahlung("2026-09-05", "Rechnung", 27_000),
        korrektur("2026-09-10", frei(-5_000, "LEHRE")),
        korrektur("2026-10-05", frei(-5_000, "PV")),
        zahlung("2026-10-05", "Korrektur 1", -2_000),
        zahlung("2026-11-05", "Korrektur 2", -5_000),
      ],
      { PV: [20_000, 0, -5_000, 0], LEHRE: [7_000, -2_000, 0, 0] },
    ));
});
