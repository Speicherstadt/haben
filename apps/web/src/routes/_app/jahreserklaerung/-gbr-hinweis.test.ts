import { describe, expect, it, vi } from "vitest";
import { schluesselHinweis } from "./-gbr.tsx";

// Der Abschnitt holt Server-Funktionen; hier zählt nur der Satz
vi.mock("../../../server/functions/gbr.ts", () => ({ getGbrReportCsv: vi.fn(), saveGbrPartnerFn: vi.fn(), saveGbrSharesFn: vi.fn() }));

/* Ohne Schlüssel kündigt die Seite gleiche Teile nur an, wenn der Vermerk der Anlage EÜR sie noch festschreiben wird (#639) */

type Report = Parameters<typeof schluesselHinweis>[0];

const gesellschafter = (number: number, gewicht: number | null = null) => ({
  number,
  name: `Testperson ${number}`,
  gewicht,
  gewinnanteil: null,
  einlagen: 0,
  entnahmen: 0,
});

const report = (rows: Report["rows"]): Report => ({
  year: 2025,
  gewinn: 0,
  gewichtSumme: rows.reduce((summe, row) => summe + (row.gewicht ?? 0), 0),
  rows,
  ohneZuordnung: { einlagen: 0, entnahmen: 0 },
  abgegeben: null,
  abweichungen: [],
});

const GLEICHE_TEILE = "gleiche Teile";

describe("schluesselHinweis", () => {
  it("kündigt gleiche Teile an, solange das Jahr ohne Vermerk und ohne Schlüssel zwei Gesellschafter hat", () => {
    expect(schluesselHinweis(report([gesellschafter(1), gesellschafter(2)]), false)).toContain(GLEICHE_TEILE);
  });

  it("verspricht mit weniger als zwei Gesellschaftern keine gleichen Teile", () => {
    expect(schluesselHinweis(report([]), false)).toBe("Erfasse mindestens zwei Gesellschafter und ihren Verteilungsschlüssel für dieses Jahr.");
    expect(schluesselHinweis(report([gesellschafter(1)]), false)).not.toContain(GLEICHE_TEILE);
  });

  it("verspricht nach dem Vermerk keine gleichen Teile mehr", () => {
    expect(schluesselHinweis(report([gesellschafter(1), gesellschafter(2)]), true)).toBe(
      "Erfasse mindestens zwei Gesellschafter und ihren Verteilungsschlüssel für dieses Jahr.",
    );
  });

  it("entfällt mit gespeichertem Schlüssel", () => {
    expect(schluesselHinweis(report([gesellschafter(1, 1), gesellschafter(2, 2)]), false)).toBeNull();
  });
});
