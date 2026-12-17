import { describe, expect, it } from "vitest";
import { cashBookFilename, cashBookTotals, cashBookTotalsByLabel } from "./cash-book.ts";

describe("Kassenbuch als Bericht (#3363)", () => {
  it("summiert Einnahmen und Ausgaben getrennt, beide ohne Vorzeichen", () => {
    expect(cashBookTotals([{ amount: 119_000 }, { amount: -4_500 }, { amount: 100 }])).toEqual({ income: 119_100, expense: 4_500 });
    expect(cashBookTotals([])).toEqual({ income: 0, expense: 0 });
  });

  it("summiert je Art in der Reihenfolge des Kassenbuchs, der Storno auf der Seite seiner Gegenzeile", () => {
    const entries = [
      { label: "Privatentnahme", amount: -2_500 },
      { label: "Bareinnahme", amount: 10_700 },
      { label: "Privatentnahme", amount: 2_500 },
    ];
    expect(cashBookTotalsByLabel(entries)).toEqual([
      { label: "Privatentnahme", income: 2_500, expense: 2_500 },
      { label: "Bareinnahme", income: 10_700, expense: 0 },
    ]);
  });

  it("benennt die Datei nach Zeitraum und Firma", () => {
    expect(cashBookFilename({ von: "2026-03-01", bis: "2026-03-31" }, "pdf", "Muster-GmbH")).toBe("Kassenbuch-2026-03-Muster-GmbH.pdf");
    expect(cashBookFilename({ von: "2026-04-01", bis: "2026-06-30" }, "csv", "")).toBe("Kassenbuch-2026-Q2.csv");
    expect(cashBookFilename({ von: "2026-01-01", bis: "2026-12-31" }, "csv", "")).toBe("Kassenbuch-2026.csv");
  });
});
