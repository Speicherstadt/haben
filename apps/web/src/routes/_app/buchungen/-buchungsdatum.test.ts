import { describe, expect, it } from "vitest";
import { formatDate } from "../../../lib/format.ts";
import { buchungsdatumFehler } from "./-buchungsdatum.ts";

const heute = "2026-11-20";

describe("buchungsdatumFehler", () => {
  it("verlangt ein Datum", () => {
    expect(buchungsdatumFehler("", heute, "umbuchung")).toBe("Datum fehlt.");
  });

  it("lässt heute und frühere Tage zu, keinen Tag in der Zukunft", () => {
    expect(buchungsdatumFehler(heute, heute, "umbuchung")).toBeNull();
    expect(buchungsdatumFehler("2026-03-15", heute, "umbuchung")).toBeNull();
    expect(buchungsdatumFehler("2026-11-21", heute, "umbuchung")).toBe(`Datum darf nicht nach dem ${formatDate(heute)} liegen.`);
  });

  it("verlangt ein Datum, wenn nach dem Leeren des Felds die Eröffnungsbuchung gewählt ist", () => {
    // Die Wahl der Eröffnungsbuchung setzt den Tag auf `${date.slice(0, 4)}-01-01` (neu.tsx), bei leerem Feld also auf „-01-01“
    expect(buchungsdatumFehler("-01-01", heute, "eroeffnung")).toBe("Datum fehlt.");
  });

  it("verlangt bei einer Eröffnungsbuchung den 1. Januar, die Zukunft geht vor", () => {
    expect(buchungsdatumFehler("2026-01-01", heute, "eroeffnung")).toBeNull();
    expect(buchungsdatumFehler("2026-02-01", heute, "eroeffnung")).toBe("Datum muss bei einer Eröffnungsbuchung der 1. Januar sein.");
    expect(buchungsdatumFehler("2027-01-01", heute, "eroeffnung")).toBe(`Datum darf nicht nach dem ${formatDate(heute)} liegen.`);
  });
});
