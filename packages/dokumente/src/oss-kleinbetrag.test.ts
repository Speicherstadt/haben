import { describe, expect, it } from "vitest";
import { sampleBuyer, sampleDocument } from "./samples.ts";
import { validateForFormat } from "./validate.ts";

// § 33 Satz 3 UStDV nimmt Fernverkäufe nach § 3c UStG von der Kleinbetragsrechnung aus:
// https://www.gesetze-im-internet.de/ustdv_1980/__33.html
const rechnung = (taxTreatment: "oss_lieferung" | "oss_leistung") => ({
  ...sampleDocument({
    buyer: { ...sampleBuyer, land: "ES", strasse: "", plz: "", ort: "", ustId: undefined },
    lines: [{ description: "Lampe", quantity: 1000, unit: "Stk.", unitPrice: 10_000, taxRate: 2100 }] as never,
    taxTreatment,
  }),
  issueDate: "2026-09-20",
  serviceFrom: "2026-09-20",
  serviceTo: "2026-09-20",
  foreignPlace: { country: "ES", noForeignVat: false },
});

describe("Kleinbetragsrechnung im One-Stop-Shop", () => {
  it("verlangt beim Fernverkauf auch bis 250 € die Anschrift des Kunden", () => {
    const doc = rechnung("oss_lieferung");
    expect(doc.totals.gross).toBe(12_100);
    expect(validateForFormat(doc).join(" ")).toMatch(/Anschrift|Straße|PLZ|Ort/);
  });

  it("lässt die digitale Leistung (§ 3a Abs. 5 UStG) als Kleinbetragsrechnung zu", () => {
    expect(validateForFormat(rechnung("oss_leistung"))).toEqual([]);
  });
});
