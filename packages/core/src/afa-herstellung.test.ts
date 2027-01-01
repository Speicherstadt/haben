import { describe, expect, it } from "vitest";
import { depreciationSchedule, type ScheduleAsset } from "./afa.ts";
import { asCompleted, completionIssues, constructionAccountIssues, constructionCost, isUnderConstruction } from "./afa-herstellung.ts";

/*
 * Beispiel aus #3466: Rechnungen über 10.000 € (März 2026), 5.000 € (Juni 2026) und 3.000 € (September 2026), fertig im
 * Februar 2027, linear über 6 Jahre. Gegenrechnung: 18.000 € / 72 × 11 = 2.750 € für 2027, je 3.000 € bis 2032, 250 € im
 * Januar 2033.
 */
const anlage: ScheduleAsset = {
  acquisitionDate: "2027-02-15",
  cost: 1_000_000,
  method: "linear",
  usefulLifeMonths: 72,
  additions: [
    { date: "2026-06-10", amount: 500_000 },
    { date: "2026-09-20", amount: 300_000 },
  ],
};

const afaJeJahr = (asset: ScheduleAsset) => depreciationSchedule(asCompleted(asset)).map(({ year, depreciation }) => [year, depreciation]);

describe("Anlage im Bau (#3466)", () => {
  it("rechnet alle Kosten bis zur Fertigstellung als Herstellungskosten und schreibt ab deren Monat ab", () => {
    const plan = depreciationSchedule(asCompleted(anlage));
    expect(plan[0]).toMatchObject({ year: 2027, opening: 0, addition: 1_800_000, depreciation: 275_000, closing: 1_525_000 });
    expect(afaJeJahr(anlage)).toEqual([
      [2027, 275_000],
      [2028, 300_000],
      [2029, 300_000],
      [2030, 300_000],
      [2031, 300_000],
      [2032, 300_000],
      [2033, 25_000],
    ]);
    expect(plan.reduce((s, r) => s + r.depreciation, 0)).toBe(1_800_000);
    expect(constructionCost(anlage.cost, anlage.additions!)).toBe(1_800_000);
  });

  it("schreibt nach einer Herabsetzung um den IAB von 9.000 € nur die übrige Hälfte ab (§ 7g Abs. 2 EStG)", () => {
    // Die Herabsetzung mindert die Herstellungskosten; scheduleInput zieht sie im Server von den gesamten Kosten ab
    const hergestellt = asCompleted(anlage);
    const gemindert = { ...hergestellt, cost: hergestellt.cost - 900_000 };
    expect(depreciationSchedule(gemindert).map(({ year, depreciation }) => [year, depreciation])).toEqual([
      [2027, 137_500],
      [2028, 150_000],
      [2029, 150_000],
      [2030, 150_000],
      [2031, 150_000],
      [2032, 150_000],
      [2033, 12_500],
    ]);
  });

  it("lässt Kosten nach der Fertigstellung nachträgliche Herstellungskosten bleiben", () => {
    const mitSpaeteren = { ...anlage, additions: [...anlage.additions!, { date: "2028-03-01", amount: 120_000 }] };
    const hergestellt = asCompleted(mitSpaeteren);
    expect(hergestellt.cost).toBe(1_800_000);
    expect(hergestellt.additions).toEqual([{ date: "2028-03-01", amount: 120_000 }]);
  });

  it("lehnt eine Fertigstellung in der Zukunft, vor den letzten Kosten und als GWG oder Sammelposten ab", () => {
    const basis = { heute: "2027-02-15", ersteKosten: "2026-03-05", additions: anlage.additions!, method: "linear" as const };
    expect(completionIssues({ ...basis, datum: "2027-02-15" })).toEqual([]);
    expect(completionIssues({ ...basis, datum: "2026-09-20" })).toEqual([]);
    expect(completionIssues({ ...basis, datum: "2026-08-31" })).toEqual(["Die Fertigstellung liegt vor den letzten Kosten vom 20.09.2026"]);
    expect(completionIssues({ ...basis, datum: "2027-02-16" })).toEqual([
      "Die Fertigstellung liegt in der Zukunft; trag sie ein, sobald die Anlage genutzt werden kann",
    ]);
    expect(completionIssues({ ...basis, datum: "2027-02-15", method: "gwg" })).toEqual([
      "Eine Anlage im Bau wird nicht als GWG oder Sammelposten abgeschrieben",
    ]);
  });

  it("lehnt die AfA für Elektrofahrzeuge ab: § 7 Abs. 2a EStG nennt nur angeschaffte Fahrzeuge, nicht hergestellte", () => {
    const basis = { heute: "2027-02-15", ersteKosten: "2026-03-05", additions: anlage.additions!, datum: "2027-02-15" };
    expect(completionIssues({ ...basis, method: "elektro" })).toEqual([
      "Die AfA für Elektrofahrzeuge (§ 7 Abs. 2a EStG) gibt es nur für angeschaffte Fahrzeuge, eine Anlage im Bau ist hergestellt",
    ]);
    // § 7 Abs. 2 EStG nennt „angeschafft oder hergestellt“: degressiv bleibt wählbar, ebenso linear und die Nutzungsdauer von einem Jahr
    for (const method of ["linear", "degressiv", "digital"] as const) expect(completionIssues({ ...basis, method })).toEqual([]);
  });

  it("im Bau nur mit Konto im Bau und ohne Umbuchung; ein Konto im Bau aus dem anderen Kontenrahmen meldet sich", () => {
    expect(isUnderConstruction({ constructionAccount: "0498", completionEntryId: null })).toBe(true);
    expect(isUnderConstruction({ constructionAccount: "0498", completionEntryId: "e1" })).toBe(false);
    expect(isUnderConstruction({ constructionAccount: null, completionEntryId: null })).toBe(false);
    expect(constructionAccountIssues("0498", "SKR03")).toEqual([]);
    expect(constructionAccountIssues("0785", "SKR04")).toEqual([]);
    expect(constructionAccountIssues("0498", "SKR04")).toEqual(["Die Anlage steht auf Konto 0498 eines früheren Kontenrahmens"]);
  });
});
