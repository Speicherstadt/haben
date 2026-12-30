import { describe, expect, it } from "vitest";
import { verjaehrtZumJahresende } from "./verjaehrung.ts";

describe("Verjährung zum Jahresende (§§ 195, 199 BGB)", () => {
  it("warnt ab Oktober im dritten Jahr nach dem der Entstehung", () => {
    expect(verjaehrtZumJahresende("2023-03-10", "2023-03-24", "2026-09-30")).toBe(false);
    expect(verjaehrtZumJahresende("2023-03-10", "2023-03-24", "2026-10-01")).toBe(true);
    expect(verjaehrtZumJahresende("2023-03-10", "2023-03-24", "2026-12-31")).toBe(true);
  });

  it("warnt nicht zu früh und nicht mehr danach", () => {
    expect(verjaehrtZumJahresende("2024-01-02", "2024-01-16", "2026-12-01")).toBe(false);
    expect(verjaehrtZumJahresende("2023-03-10", "2023-03-24", "2027-10-01")).toBe(false);
  });

  it("zählt bei Leistung und Fälligkeit über den Jahreswechsel nur das frühere Jahr", () => {
    expect(verjaehrtZumJahresende("2023-12-20", "2024-01-03", "2026-11-01")).toBe(true);
    expect(verjaehrtZumJahresende("2023-12-20", "2024-01-03", "2027-11-01")).toBe(false);
  });

  it("zählt bei Vorauszahlung die Fälligkeit, wenn die Leistung später liegt", () => {
    expect(verjaehrtZumJahresende("2024-02-01", "2023-12-15", "2026-11-01")).toBe(true);
    expect(verjaehrtZumJahresende("2024-02-01", "2023-12-15", "2027-11-01")).toBe(false);
  });
});
