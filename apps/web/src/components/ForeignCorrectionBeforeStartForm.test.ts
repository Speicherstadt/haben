import { describe, expect, it } from "vitest";
import { korrekturArt } from "./ForeignCorrectionBeforeStartForm.tsx";

// #3293: Die Aufschrift folgt der Art der E-Rechnung, soweit sie eindeutig ist
describe("Storno oder Korrektur vor dem Start: Art laut E-Rechnung", () => {
  it("nennt eine berichtigte Rechnung (Typ 384) Korrektur", () => {
    expect(korrekturArt("384")).toBe("Korrektur");
  });

  it("legt sich bei einer Gutschrift (381) nicht fest: Sie ist auch bei Haben Storno wie Teilkorrektur", () => {
    for (const typeCode of ["381", "380"]) expect(korrekturArt(typeCode)).toBe("Storno oder Korrektur");
  });
});
