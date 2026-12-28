import { describe, expect, it } from "vitest";
import { freeCost, rechargeAmounts, rechargesOnCancellation, rechargeStand, rechargeTitle, suggestedUnitPrice } from "./weiterberechnung.ts";

/* Texte und Beträge der Weiterberechnungen (#1519) */

const nbsp = (text: string) => text.replaceAll(" €", "\u00a0€");
const teil = (costCents: number, invoiceId: string | null = null, invoiceNumber: string | null = null) => ({ costCents, invoiceId, invoiceNumber });

describe("Weiterberechnung am Beleg (#1519)", () => {
  it("nennt, was abgerechnet und was noch offen ist; der Rest ist keine Warnung", () => {
    expect(rechargeStand(9_000, [])).toBe(nbsp("0,00 € von 90,00 € weiterberechnet"));
    expect(rechargeStand(9_000, [teil(5_000, "a")])).toBe(nbsp("50,00 € von 90,00 € weiterberechnet"));
    expect(rechargeStand(9_000, [teil(5_000, "a"), teil(1_000)])).toBe(nbsp("50,00 € von 90,00 € weiterberechnet, weitere 10,00 € noch nicht abgerechnet"));
    expect(rechargeStand(9_000, [teil(5_000, "a"), teil(4_000)])).toBe(nbsp("50,00 € von 90,00 € weiterberechnet, weitere 40,00 € noch nicht abgerechnet"));
    expect(rechargeStand(9_000, [teil(5_000, "a"), teil(4_000, "b")])).toBe("Vollständig weiterberechnet");
  });

  it("rechnet den freien Rest", () => {
    expect(freeCost(9_000, [teil(5_000, "a"), teil(1_000)])).toBe(3_000);
  });

  it("verteilt den Kostenanteil auf die Menge, kaufmännisch gerundet", () => {
    expect(suggestedUnitPrice(50_000, 5_000)).toBe(10_000);
    expect(suggestedUnitPrice(10_000, 3_000)).toBe(3_333);
    expect(suggestedUnitPrice(1_000, 1_500)).toBe(667);
    expect(suggestedUnitPrice(null, 1_000)).toBeNull();
    expect(suggestedUnitPrice(1_000, 0)).toBeNull();
  });

  it("rechnet den Verkaufspreis der Menge wie die Rechnung", () => {
    expect(
      rechargeAmounts([
        { quantity: 3_000, unitPriceCents: 3_333 },
        { quantity: 500, unitPriceCents: 101 },
      ]),
    ).toBe(9_999 + 51);
    expect(rechargeTitle({ quantity: 1_500, unit: "Std.", description: "Beratung" })).toBe("1,5\u00a0Std. Beratung");
  });

  it("sagt vor dem Storno des Belegs, was entfällt und welche Rechnung bleibt, jede einmal", () => {
    const an = (contactName: string, invoiceId: string | null = null, invoiceNumber: string | null = null) => ({ contactName, invoiceId, invoiceNumber });
    const bleibt = "Daran ändert der Storno nichts; prüfe, ob das so noch stimmt.";
    expect(rechargesOnCancellation([])).toBeNull();
    expect(rechargesOnCancellation([an("Nordwerk")])).toBe("Eine offene Weiterberechnung entfällt.");
    expect(rechargesOnCancellation([an("Nordwerk"), an("Rheinpixel")])).toBe("2 offene Weiterberechnungen entfallen.");
    expect(rechargesOnCancellation([an("Nordwerk", "a", "2026-004"), an("Nordwerk", "a", "2026-004"), an("Rheinpixel", "b")])).toBe(
      `Schon weiterberechnet: Rechnung 2026-004 an Nordwerk, Rechnungsentwurf an Rheinpixel. ${bleibt}`,
    );
    expect(rechargesOnCancellation([an("Nordwerk", "a", "2026-004"), an("Rheinpixel")])).toBe(
      `Eine offene Weiterberechnung entfällt. Schon weiterberechnet: Rechnung 2026-004 an Nordwerk. ${bleibt}`,
    );
  });
});
