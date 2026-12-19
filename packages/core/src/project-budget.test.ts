import { describe, expect, it } from "vitest";
import { confirmableProjectWarnings, projectBudgetFigures, projectConfirmationKey, projectWarnings, type ProjectBudgetState } from "./project-budget.ts";

const stand = (teil: Partial<ProjectBudgetState> = {}): ProjectBudgetState => ({ budget: 1_000_000, endsOn: "2026-12-31", used: 0, planned: 0, ...teil });

describe("Projektbudget: Rest und Verbrauch", () => {
  it("rechnet Rest, Rest nach Entwürfen und Verbrauch in Basispunkten", () => {
    expect(projectBudgetFigures(stand({ used: 250_000, planned: 100_000 }), "2026-06-01")).toEqual({
      rest: 750_000,
      restAfterPlanned: 650_000,
      usedBp: 2500,
      overrun: false,
      expired: false,
    });
  });

  it("meldet überschritten erst unter 0 und abgelaufen erst nach dem letzten Tag", () => {
    expect(projectBudgetFigures(stand({ used: 1_000_000 }), "2026-12-31")).toMatchObject({ rest: 0, overrun: false, expired: false });
    expect(projectBudgetFigures(stand({ used: 1_000_001 }), "2027-01-01")).toMatchObject({ rest: -1, overrun: true, expired: true });
  });

  it("hat ohne Budget weder Rest noch Anteil, bei Budget 0 keinen Anteil", () => {
    expect(projectBudgetFigures(stand({ budget: null, endsOn: null, used: 500 }), "2026-01-01")).toEqual({
      rest: null,
      restAfterPlanned: null,
      usedBp: null,
      overrun: false,
      expired: false,
    });
    expect(projectBudgetFigures(stand({ budget: 0, used: 500 }), "2026-01-01")).toMatchObject({ rest: -500, usedBp: null, overrun: true });
  });
});

describe("Projektbudget: Hinweise zu einer Rechnung", () => {
  const rechnung = { net: 300_000, serviceDate: "2026-06-30" };

  it("warnt nicht, solange die Rechnung in den Rest passt, auch genau bis 0", () => {
    expect(projectWarnings(stand({ used: 700_000 }), rechnung)).toEqual([]);
  });

  it("warnt, wenn die Rechnung über den Rest geht, mit Rest und Netto", () => {
    expect(projectWarnings(stand({ used: 700_001 }), rechnung)).toEqual([{ kind: "budget", rest: 299_999, net: 300_000 }]);
  });

  it("nennt die anderen Entwürfe nur, wenn erst sie das Budget sprengen, und fragt dafür nicht nach", () => {
    const hinweise = projectWarnings(stand({ used: 500_000, planned: 300_000 }), rechnung);
    expect(hinweise).toEqual([{ kind: "budgetWithDrafts", restAfterPlanned: 200_000, net: 300_000 }]);
    expect(confirmableProjectWarnings(hinweise)).toEqual([]);
  });

  it("warnt bei einer Leistung nach dem Enddatum, nicht am letzten Tag", () => {
    expect(projectWarnings(stand(), { net: 1, serviceDate: "2026-12-31" })).toEqual([]);
    expect(projectWarnings(stand(), { net: 1, serviceDate: "2027-01-01" })).toEqual([{ kind: "endDate", endsOn: "2026-12-31", serviceDate: "2027-01-01" }]);
  });

  it("gibt einer Gutschrift ohne positives Netto keinen Budgethinweis, auch bei überschrittenem Budget", () => {
    expect(projectWarnings(stand({ used: 2_000_000 }), { net: -10_000, serviceDate: "2026-06-30" })).toEqual([]);
    expect(projectWarnings(stand({ used: 2_000_000 }), { net: 0, serviceDate: "2026-06-30" })).toEqual([]);
  });

  it("prüft ohne Budget und ohne Ende nichts", () => {
    expect(projectWarnings(stand({ budget: null, endsOn: null, used: 9_999_999 }), { net: 1, serviceDate: "2030-01-01" })).toEqual([]);
  });

  it("ändert den Schlüssel der Rückfrage mit Rest, Netto, Datum und Projekt, nicht mit dem Entwurfshinweis", () => {
    const a = projectWarnings(stand({ used: 800_000 }), rechnung);
    const b = projectWarnings(stand({ used: 800_001 }), rechnung);
    expect(projectConfirmationKey("p1", a)).not.toBe(projectConfirmationKey("p1", b));
    expect(projectConfirmationKey("p1", a)).not.toBe(projectConfirmationKey("p2", a));
    expect(projectConfirmationKey("p1", [{ kind: "budgetWithDrafts", restAfterPlanned: 1, net: 2 }])).toBe("p1");
  });
});
