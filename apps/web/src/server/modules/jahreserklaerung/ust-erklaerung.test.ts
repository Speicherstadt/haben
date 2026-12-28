import type { UstErklaerungFigures } from "@haben/elster";
import { describe, expect, it } from "vitest";
import { ustErklaerungGeschuldet } from "./ust-erklaerung.ts";

/** § 19 Abs. 1 Satz 2, § 18 Abs. 4a UStG (#4171) */
describe("ustErklaerungGeschuldet", () => {
  const geschuldet = (kleinunternehmer: boolean, year: number, figures: Partial<UstErklaerungFigures> = {}) =>
    ustErklaerungGeschuldet(kleinunternehmer, year, figures as UstErklaerungFigures);

  it.each([
    ["Erwerb zu 19 %", { tax89: 19_000 }],
    ["Erwerb zu 7 %", { tax93: 7_000 }],
    ["§ 13b, EU-Leistung", { kz47: 19_000 }],
    ["§ 13b, Drittland und Bauleistung", { kz85: 19_000 }],
  ])("Kleinunternehmer ab 2024 mit %s: abzugeben", (_name, figures) => {
    expect(geschuldet(true, 2026, figures)).toBe(true);
  });

  it("Kleinunternehmer ohne selbst geschuldete Steuer: erst ab 2024 nicht mehr; sonst immer", () => {
    expect(geschuldet(true, 2023)).toBe(true);
    expect(geschuldet(true, 2024, { tax89: 0, tax93: 0, kz47: 0, kz85: 0 })).toBe(false);
    expect(geschuldet(false, 2026)).toBe(true);
  });
});
