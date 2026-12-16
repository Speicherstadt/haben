import { describe, expect, it } from "vitest";
import {
  einmalplan13b,
  entstanden13b,
  MAX_TEILLEISTUNGEN_13B,
  mehrereTeilleistungsmonate,
  teilleistungsmonate,
  teilleistungenProblem,
  teilleistungsplan13b,
} from "./steuer13b-teilleistungen.ts";

/*
 * Teilleistungen je Monat bei § 13b Abs. 1 UStG (#2182): Bei einer Leistung über mehrere Monate mit monatlichen
 * Teilleistungen (§ 13b Abs. 4 Satz 1 mit § 13 Abs. 1 Nr. 1 Buchst. a Satz 2 und 3 UStG, UStAE 13.4) entsteht die Steuer
 * je Teilleistung mit Ablauf des Monats, in dem sie endet. Haben verteilt Netto und Steuer gleichmäßig, der Rest geht auf
 * die letzte; eine Zahlung vorher bringt ihren Anteil in den Monat der Zahlung, wenn er größer ist.
 */

describe("Monatsabschnitte eines Leistungszeitraums (#2182)", () => {
  it("Beginn am Monatsersten: wie Kalendermonate", () => {
    expect(teilleistungsmonate("2026-01-01", "2026-03-31")).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });

  it("Beginn mitten im Monat: Abschnitt k endet am Tag vor dem k-ten Monatstag, die Steuer zum Ende dieses Monats", () => {
    // 15.01.–14.02., 15.02.–14.03., 15.03.–14.04.: Februar, März, April
    expect(teilleistungsmonate("2026-01-15", "2026-04-14")).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("angebrochener letzter Abschnitt: eine eigene Teilleistung, auch im selben Monat wie die vorige", () => {
    // 15.04.–20.04. ist der vierte Abschnitt; er endet wie der dritte im April
    expect(teilleistungsmonate("2026-01-15", "2026-04-20")).toEqual(["2026-02-28", "2026-03-31", "2026-04-30", "2026-04-30"]);
  });

  it("über den Jahreswechsel", () => {
    expect(teilleistungsmonate("2026-11-01", "2027-02-28")).toEqual(["2026-11-30", "2026-12-31", "2027-01-31", "2027-02-28"]);
  });

  it("Beginn am 31.: fehlt der Monatstag, endet der Abschnitt mit dem Monat (§ 188 Abs. 3 BGB)", () => {
    expect(teilleistungsmonate("2026-01-31", "2026-04-30")).toEqual(["2026-02-28", "2026-03-31", "2026-04-30"]);
  });

  it("mehrere Teilleistungen erst, wenn sie in verschiedenen Monaten enden", () => {
    expect(mehrereTeilleistungsmonate("2026-01-01", "2026-03-31")).toBe(true);
    expect(mehrereTeilleistungsmonate("2026-01-15", "2026-02-10")).toBe(false);
    // Zwei Abschnitte, beide im Februar
    expect(teilleistungsmonate("2026-01-20", "2026-02-25")).toEqual(["2026-02-28", "2026-02-28"]);
    expect(mehrereTeilleistungsmonate("2026-01-20", "2026-02-25")).toBe(false);
    expect(mehrereTeilleistungsmonate("2026-01-01", null)).toBe(false);
    expect(mehrereTeilleistungsmonate(null, "2026-03-31")).toBe(false);
    expect(mehrereTeilleistungsmonate("2026-03-31", "2026-01-01")).toBe(false);
  });

  it("höchstens 60 Teilleistungen; darüber bricht die Zählung nach der 61. ab", () => {
    expect(MAX_TEILLEISTUNGEN_13B).toBe(60);
    expect(teilleistungsmonate("2026-01-01", "2030-12-31")).toHaveLength(60);
    expect(teilleistungsmonate("2026-01-01", "2031-01-31")).toHaveLength(61);
    expect(teilleistungsmonate("2026-01-01", "2099-12-31")).toHaveLength(61);
  });
});

describe("Plan der Teilleistungen nach § 13b (#2182)", () => {
  it("gleichmäßig verteilt: je Monat ein Drittel von Netto, Steuer und abziehbarem Teil", () => {
    expect(teilleistungsplan13b([{ base: 30_000, tax: 5_700 }], 5_700, "2026-01-01", "2026-03-31")).toEqual({
      teile: 3,
      eintraege: [
        { tag: "2026-01-31", teile: 1, kumuliert: { base: 10_000, tax: 1_900, abziehbar: 1_900 } },
        { tag: "2026-02-28", teile: 2, kumuliert: { base: 20_000, tax: 3_800, abziehbar: 3_800 } },
        { tag: "2026-03-31", teile: 3, kumuliert: { base: 30_000, tax: 5_700, abziehbar: 5_700 } },
      ],
    });
  });

  it("Rest auf die letzte Teilleistung: abgeschnitten je Teil, die letzte bekommt, was fehlt", () => {
    const plan = teilleistungsplan13b([{ base: 10_000, tax: 1_900 }], 1_900, "2026-01-01", "2026-03-31");
    expect(plan.eintraege.map((e) => e.kumuliert)).toEqual([
      { base: 3_333, tax: 633, abziehbar: 633 },
      { base: 6_666, tax: 1_266, abziehbar: 1_266 },
      { base: 10_000, tax: 1_900, abziehbar: 1_900 },
    ]);
  });

  it("je Satz verteilt, dann zusammengezählt", () => {
    const plan = teilleistungsplan13b(
      [
        { base: 10_000, tax: 1_900 },
        { base: 20_000, tax: 1_400 },
      ],
      3_300,
      "2026-01-01",
      "2026-03-31",
    );
    expect(plan.eintraege.map((e) => e.kumuliert)).toEqual([
      { base: 9_999, tax: 1_099, abziehbar: 1_099 },
      { base: 19_998, tax: 2_198, abziehbar: 2_198 },
      { base: 30_000, tax: 3_300, abziehbar: 3_300 },
    ]);
  });

  it("Teilabzug und Privatanteil: der abziehbare Teil kumuliert gerundet nach dem Anteil an der Steuer", () => {
    const plan = teilleistungsplan13b([{ base: 10_000, tax: 1_900 }], 1_330, "2026-01-01", "2026-03-31");
    expect(plan.eintraege.map((e) => e.kumuliert.abziehbar)).toEqual([443, 886, 1_330]);
    expect(teilleistungsplan13b([{ base: 10_000, tax: 1_900 }], 0, "2026-01-01", "2026-03-31").eintraege.map((e) => e.kumuliert.abziehbar)).toEqual([0, 0, 0]);
  });

  it("angebrochene Monate: Abschnitte im selben Monat stehen als ein Eintrag mit beiden Teilen", () => {
    const plan = teilleistungsplan13b([{ base: 40_000, tax: 7_600 }], 7_600, "2026-01-15", "2026-04-20");
    expect(plan.teile).toBe(4);
    expect(plan.eintraege).toEqual([
      { tag: "2026-02-28", teile: 1, kumuliert: { base: 10_000, tax: 1_900, abziehbar: 1_900 } },
      { tag: "2026-03-31", teile: 2, kumuliert: { base: 20_000, tax: 3_800, abziehbar: 3_800 } },
      { tag: "2026-04-30", teile: 4, kumuliert: { base: 40_000, tax: 7_600, abziehbar: 7_600 } },
    ]);
  });

  it("über den Jahreswechsel: je Monat ein Eintrag, das neue Jahr wie das alte", () => {
    const plan = teilleistungsplan13b([{ base: 40_000, tax: 7_600 }], 7_600, "2026-11-01", "2027-02-28");
    expect(plan.eintraege.map((e) => e.tag)).toEqual(["2026-11-30", "2026-12-31", "2027-01-31", "2027-02-28"]);
    expect(plan.eintraege.map((e) => e.kumuliert.tax)).toEqual([1_900, 3_800, 5_700, 7_600]);
  });

  it("frühestens am Tag der Belegbuchung: frühere Monate rücken auf diesen Tag und stehen dort zusammen", () => {
    const plan = teilleistungsplan13b([{ base: 30_000, tax: 5_700 }], 5_700, "2026-01-01", "2026-03-31", "2026-03-10");
    expect(plan.eintraege).toEqual([
      { tag: "2026-03-10", teile: 2, kumuliert: { base: 20_000, tax: 3_800, abziehbar: 3_800 } },
      { tag: "2026-03-31", teile: 3, kumuliert: { base: 30_000, tax: 5_700, abziehbar: 5_700 } },
    ]);
  });

  it("ohne Teilleistungen: ein Eintrag mit der ganzen Steuer", () => {
    const gesamt = { base: 30_000, tax: 5_700, abziehbar: 5_700 };
    expect(einmalplan13b(gesamt, "2026-03-31")).toEqual({ teile: 1, eintraege: [{ tag: "2026-03-31", teile: 1, kumuliert: gesamt }] });
  });
});

describe("Entstandene Steuer bis zum Ende eines Monats (#2182)", () => {
  const gesamt = { base: 30_000, tax: 5_700, abziehbar: 5_700 };
  const plan = teilleistungsplan13b([{ base: 30_000, tax: 5_700 }], 5_700, "2026-01-01", "2026-03-31");

  it("unbezahlt: was der Plan bis dahin ausgeführt hat, vor dem ersten Monat nichts", () => {
    expect(entstanden13b(plan, gesamt, 30_000, 0, "2025-12-31")).toEqual({ base: 0, tax: 0, abziehbar: 0 });
    expect(entstanden13b(plan, gesamt, 30_000, 0, "2026-01-31")).toEqual({ base: 10_000, tax: 1_900, abziehbar: 1_900 });
    expect(entstanden13b(plan, gesamt, 30_000, 0, "2026-02-28")).toEqual({ base: 20_000, tax: 3_800, abziehbar: 3_800 });
    expect(entstanden13b(plan, gesamt, 30_000, 0, "2026-12-31")).toEqual(gesamt);
  });

  it("ganz vorausbezahlt: alles im Monat der Zahlung (§ 13b Abs. 4 Satz 2 UStG)", () => {
    expect(entstanden13b(plan, gesamt, 30_000, 30_000, "2025-12-31")).toEqual(gesamt);
  });

  it("halb bezahlt: der größere Anteil aus Zahlung und Ausführung", () => {
    expect(entstanden13b(plan, gesamt, 30_000, 15_000, "2026-01-31")).toEqual({ base: 15_000, tax: 2_850, abziehbar: 2_850 });
    expect(entstanden13b(plan, gesamt, 30_000, 15_000, "2026-02-28")).toEqual({ base: 20_000, tax: 3_800, abziehbar: 3_800 });
  });

  it("Gleichstand von Zahlung und Ausführung: je Wert der größere Betrag, damit der Stand nicht hinter den Vormonat fällt", () => {
    const saetze = [
      { base: 10_000, tax: 1_900 },
      { base: 20_000, tax: 1_400 },
    ];
    const zwei = teilleistungsplan13b(saetze, 3_300, "2026-01-01", "2026-03-31");
    const summe = { base: 30_000, tax: 3_300, abziehbar: 3_300 };
    // Ein Drittel bezahlt, ein Drittel ausgeführt: anteilig gerundet 10.000 / 1.100, nach Plan abgeschnitten 9.999 / 1.099
    expect(entstanden13b(zwei, summe, 30_000, 10_000, "2026-01-31")).toEqual({ base: 10_000, tax: 1_100, abziehbar: 1_100 });
    expect(entstanden13b(zwei, summe, 30_000, 10_001, "2026-01-31")).toEqual({ base: 10_001, tax: 1_100, abziehbar: 1_100 });
  });

  it("über den Betrag hinaus bezahlt zählt wie ganz bezahlt; ohne Betrag gilt der Plan", () => {
    expect(entstanden13b(plan, gesamt, 30_000, 45_000, "2026-01-31")).toEqual(gesamt);
    expect(entstanden13b(plan, gesamt, 0, 0, "2026-01-31")).toEqual({ base: 10_000, tax: 1_900, abziehbar: 1_900 });
  });

  it("ohne Teilleistungen: bis zum Monat der Leistung die Zahlung, ab dann alles", () => {
    const einmal = einmalplan13b(gesamt, "2026-03-31");
    expect(entstanden13b(einmal, gesamt, 30_000, 15_000, "2026-02-28")).toEqual({ base: 15_000, tax: 2_850, abziehbar: 2_850 });
    expect(entstanden13b(einmal, gesamt, 30_000, 0, "2026-03-31")).toEqual(gesamt);
  });
});

describe("Wann das Häkchen „Teilleistungen je Monat“ geht (#2182)", () => {
  const abo = { reverseCharge: "eu", von: "2026-01-01", bis: "2026-03-31" };

  it("EU-Leistung mit Zeitraum über mehrere Monate, höchstens 60 Teilleistungen: in Ordnung", () => {
    expect(teilleistungenProblem(abo)).toBeNull();
    expect(teilleistungenProblem({ ...abo, bis: "2030-12-31" })).toBeNull();
  });

  it("sonst ein Satz, der sagt, was fehlt", () => {
    expect(teilleistungenProblem({ ...abo, reverseCharge: "drittland" })).toMatch(/nur bei § 13b mit EU-Leistung/);
    expect(teilleistungenProblem({ ...abo, reverseCharge: null })).toMatch(/nur bei § 13b mit EU-Leistung/);
    expect(teilleistungenProblem({ ...abo, von: null })).toMatch(/Leistungszeitraum/);
    expect(teilleistungenProblem({ ...abo, von: "2026-01-15", bis: "2026-02-10" })).toMatch(/mehrere Monate/);
    expect(teilleistungenProblem({ ...abo, bis: "2031-01-31" })).toMatch(/Mehr als 60 Teilleistungen gehen nicht/);
  });

  // Entscheidung des Maintainers: Haben verteilt gleichmäßig, ein angebrochener letzter Monat bekäme sonst einen vollen Teil
  it("nur ganze Monatsabschnitte ab „Leistung von“", () => {
    expect(teilleistungenProblem({ ...abo, von: "2026-01-15", bis: "2026-04-14" })).toBeNull();
    expect(teilleistungenProblem({ ...abo, von: "2026-01-31", bis: "2026-03-30" })).toBeNull();
    expect(teilleistungenProblem({ ...abo, von: "2026-01-15", bis: "2026-03-31" })).toBe(
      "Teilleistungen je Monat brauchen ganze Monate ab „Leistung von“: „Leistung bis“ am 14.03.2026 oder am 14.04.2026.",
    );
    // Ein Monat davor wäre nur eine Teilleistung; dann nennt die Meldung nur das Ende danach
    expect(teilleistungenProblem({ ...abo, von: "2026-01-15", bis: "2026-03-05" })).toBe(
      "Teilleistungen je Monat brauchen ganze Monate ab „Leistung von“: „Leistung bis“ am 14.03.2026.",
    );
  });
});

// Was bis zum Ende eines Monats entstanden ist, wird nicht wieder weniger (Rundung von Zahlung und Plan)
describe("entstanden13b fällt nicht", () => {
  it("Abo über 12 Monate, 1.000,00 € netto, die Hälfte vorab bezahlt: im 6. Monat nicht weniger als im 5.", () => {
    const gesamt = { base: 100_000, tax: 19_000, abziehbar: 19_000 };
    const plan = teilleistungsplan13b([{ base: 100_000, tax: 19_000 }], 19_000, "2026-05-01", "2027-04-30");
    const fuenf = entstanden13b(plan, gesamt, 100_000, 50_000, "2026-09-30");
    const sechs = entstanden13b(plan, gesamt, 100_000, 50_000, "2026-10-31");
    expect(fuenf).toEqual({ base: 50_000, tax: 9_500, abziehbar: 9_500 });
    expect(sechs.base).toBeGreaterThanOrEqual(fuenf.base);
    expect(sechs.tax).toBeGreaterThanOrEqual(fuenf.tax);
    expect(sechs.abziehbar).toBeGreaterThanOrEqual(fuenf.abziehbar);
  });

  it("Abo über 3 Monate, 100,00 € netto, 66,66 € vorab bezahlt: im 2. Monat nicht weniger Steuer als im 1.", () => {
    const gesamt = { base: 10_000, tax: 1_900, abziehbar: 1_900 };
    const plan = teilleistungsplan13b([{ base: 10_000, tax: 1_900 }], 1_900, "2026-05-01", "2026-07-31");
    const eins = entstanden13b(plan, gesamt, 10_000, 6_666, "2026-05-31");
    const zwei = entstanden13b(plan, gesamt, 10_000, 6_666, "2026-06-30");
    expect(eins).toEqual({ base: 6_666, tax: 1_267, abziehbar: 1_267 });
    expect(zwei.tax).toBeGreaterThanOrEqual(eins.tax);
    expect(zwei.abziehbar).toBeGreaterThanOrEqual(eins.abziehbar);
  });
});
