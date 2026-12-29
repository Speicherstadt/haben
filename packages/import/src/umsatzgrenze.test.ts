import { describe, expect, it } from "vitest";
import { HOECHSTZAHL_UMSAETZE, umsatzgrenzeProblem } from "./index.ts";

describe("Höchstzahl der Umsätze je Datei", () => {
  it("lässt genau die Höchstzahl zu und rät darüber zum Aufteilen", () => {
    expect(umsatzgrenzeProblem(HOECHSTZAHL_UMSAETZE)).toBeNull();
    expect(umsatzgrenzeProblem(HOECHSTZAHL_UMSAETZE + 1)).toMatch(/100\.001 Umsätze.*höchstens 100\.000 je Datei\. Teile sie nach Zeiträumen auf/);
  });
});
