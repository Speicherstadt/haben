import { computeUstva } from "@haben/core";
import { describe, expect, it } from "vitest";
import type { PageData } from "./-zeitraum-quellen.tsx";
import { kennzahlZeilen } from "./-zeitraum-zeilen.ts";

describe("kennzahlZeilen", () => {
  // #1934: Die Bauleistung im Inland zählt in Zeile 32 (Kz 84/85); unter der Zeile steht ihr Beleg
  it("listet den Beleg der Bauleistung unter Kz 84/85, nicht unter Kz 46/47", () => {
    const quelle = {
      documentId: "d1",
      date: "2026-10-07",
      supplier: "Beispiel Montagebau GmbH",
      number: "B-7",
      rate: 1900,
      base: 50_000,
      tax: 9_500,
      deductible: 9_500,
    };
    const data = {
      figures: { revenue: [], kleinunternehmerUmsaetze: [], inputTax: [], reverseCharge: [{ ...quelle, reverseCharge: "bau" }], igErwerb: [] },
    } as unknown as PageData;
    const ustva = computeUstva({ kz81: 0, kz86: 0, kz66: 0, kz84: 50_000, kz85: 9_500, kz67: 9_500 });
    const { rcRows } = kennzahlZeilen(data, ustva, ustva, false);
    expect(rcRows.map((r) => [r.kz, r.sources.map((s) => s.supplier)])).toEqual([["84", ["Beispiel Montagebau GmbH"]]]);
  });
});
