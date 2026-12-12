import { describe, expect, it, vi } from "vitest";
import { companySchema } from "./company.ts";

// company.ts holt über db/index.ts den Client; ohne DATABASE_URL schlüge schon der Import fehl
vi.mock("../../db/index.ts", () => ({ db: {}, schema: {} }));

/*
 * Vorgaben für den Privatanteil in den Firmendaten (#2623): Haben nimmt höchstens zwei Nachkommastellen an und rundet
 * nicht selbst — die Zusage aus docs/einrichtung.md gilt auch für den Weg über die API, nicht nur fürs Formular.
 */
describe("Privatanteil-Vorgaben der Firmendaten (#2623)", () => {
  const vorgaben = companySchema.shape.privateShares;

  it("nimmt ganze Prozent und zwei Nachkommastellen an", () => {
    expect(vorgaben.safeParse({ telefon: 40 }).success).toBe(true);
    expect(vorgaben.safeParse({ telefon: 81.63 }).success).toBe(true);
    expect(vorgaben.safeParse({ telefon: 0 }).success).toBe(true);
    // In den Firmendaten reicht der Satz bis 100 %
    expect(vorgaben.safeParse({ internet: 100 }).success).toBe(true);
    expect(vorgaben.safeParse({}).success).toBe(true);
  });

  it("lehnt mehr als zwei Nachkommastellen ab, statt sie still zu runden", () => {
    const ergebnis = vorgaben.safeParse({ telefon: 81.639 });
    expect(ergebnis.success).toBe(false);
    const fehler = ergebnis.success ? [] : ergebnis.error.issues.map((i) => i.message);
    expect(fehler).toEqual(["Anteil darf höchstens zwei Nachkommastellen haben; Haben rundet eine Vorgabe nicht selbst."]);
  });

  it("hält den Bereich ein", () => {
    expect(vorgaben.safeParse({ telefon: -1 }).success).toBe(false);
    expect(vorgaben.safeParse({ telefon: 100.01 }).success).toBe(false);
  });

  it("lehnt auch einen Wert ab, der nur fast zwei Nachkommastellen hat", () => {
    expect(vorgaben.safeParse({ telefon: 81.630000001 }).success).toBe(false);
  });
});
