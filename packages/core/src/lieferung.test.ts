import { describe, expect, it } from "vitest";
import { deliveryRemainder, overDeliveries } from "./lieferung.ts";

describe("Lieferung aus dem Auftrag (#2479)", () => {
  it("Restmenge ist bestellt minus geliefert, nie unter null", () => {
    expect(deliveryRemainder(10_000, 4_000)).toBe(6_000);
    expect(deliveryRemainder(10_000, 0)).toBe(10_000);
    expect(deliveryRemainder(10_000, 12_000)).toBe(0);
  });

  it("Übermenge nennt Position und Restmenge, sperrt aber nichts", () => {
    const lines = [
      { position: 1, ordered: 10_000, delivered: 4_000, quantity: 6_000 },
      { position: 2, ordered: 4_000, delivered: 0, quantity: 5_000 },
      { position: 3, ordered: 2_000, delivered: 2_000, quantity: 1_000 },
    ];
    expect(overDeliveries(lines)).toEqual([
      { position: 2, remainder: 4_000, quantity: 5_000 },
      { position: 3, remainder: 0, quantity: 1_000 },
    ]);
  });
});
