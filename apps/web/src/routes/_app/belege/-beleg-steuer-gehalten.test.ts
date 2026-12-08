import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import {
  aenderePosition,
  beruehrteSaetze,
  neuePosition,
  positionenFuerSpeichern,
  type PositionState,
  saetzeDerPositionen,
  type SteuerLautBeleg,
  wechsleBasis,
} from "./-beleg-positionen.ts";
import { basisWechseln, ohneSaetze, saetzeDerEntfernten } from "./-beleg-steuer-gehalten.ts";
import { BelegSummen } from "./-beleg-summen.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/** Zwei Positionen zu 7 %, brutto eingegeben: 119,00 € und 107,00 € */
function zweiZuSieben() {
  const erste = aenderePosition({ ...neuePosition([], 700), category: "buero" }, { betrag: "119,00" }, "brutto");
  const zweite = aenderePosition(neuePosition([erste], 700), { betrag: "107,00" }, "brutto");
  return [erste, zweite];
}

/** Sucht im React-Baum (inkl. Funktionskomponenten ohne Hooks) einen Knopf mit diesem Text */
function findeKnopf(node: ReactNode, label: string): ReactElement<{ onClick?: () => void }> | null {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findeKnopf(child, label);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return null;
  if (typeof node.type === "function") {
    try {
      return findeKnopf((node.type as (props: unknown) => ReactNode)(node.props), label);
    } catch (error) {
      // Hilfskomponenten mit Hooks (wie FundMarke) laufen ohne React-Renderer nicht und enthalten hier keinen Knopf
      if (error instanceof Error && error.message.includes("Hooks can only be called")) return null;
      throw error;
    }
  }
  if (node.type === "button" && node.props.children === label) return node;
  return findeKnopf(node.props.children, label);
}

describe("Festgehaltene Steuer beim Umschalten brutto ↔ netto (#1975)", () => {
  it("hält die Steuer des Satzes fest, wo das Umschalten sie um Cents änderte", () => {
    // brutto: 226,00 − 211,21 = 14,79 €; netto aus 211,21 € wären es 14,78 €
    const { positionen, halten } = basisWechseln(zweiZuSieben(), {}, "brutto", "netto");
    expect(positionen.map((p) => p.betrag)).toEqual(["111,21", "100,00"]);
    expect(halten).toEqual({ 700: "14,79" });
  });

  it("Review #2463: Entfernt, folgt die festgehaltene Steuer wieder den Beträgen", () => {
    const { positionen, halten } = basisWechseln(zweiZuSieben(), {}, "brutto", "netto");
    const bleiben = positionen.slice(1);
    // Festgehalten ergäbe das für 100,00 € netto 14,79 € Steuer
    expect(saetzeDerPositionen(bleiben, halten, "netto")?.[0]?.tax).toBe(1_479);
    expect(saetzeDerPositionen(bleiben, ohneSaetze(halten, [700]), "netto")).toEqual([{ taxRate: 700, net: 10_000, tax: 700, berechnet: 700 }]);
  });

  it("eine eingetippte Steuer laut Beleg bleibt beim Umschalten, Haben hält nichts zusätzlich fest", () => {
    expect(basisWechseln(zweiZuSieben(), { 700: "14,80" }, "brutto", "netto").halten).toEqual({});
  });

  it("Codex-Review: Eine leere Zeile entfernt gibt die festgehaltene Steuer ihres Satzes nicht frei", () => {
    const [erste] = zweiZuSieben();
    expect(saetzeDerEntfernten([neuePosition([erste!], 700)])).toEqual([]);
    expect(saetzeDerEntfernten([erste!])).toEqual([700]);
  });

  it("ohneSaetze lässt die anderen Sätze stehen", () => {
    expect(ohneSaetze({ 700: "1,00", 1900: "2,00" }, [700])).toEqual({ 1900: "2,00" });
  });

  it("Review #2463: „Rest als Position“ gibt eine automatisch festgehaltene Steuer frei statt den ganzen Rest als Netto zu buchen", () => {
    const [erste] = zweiZuSieben();
    const { positionen: start, halten } = basisWechseln([erste!], {}, "brutto", "netto");
    // 119,00 € brutto zu 7 % → 111,21 € netto, Haben hält 7,79 € fest
    expect(halten).toEqual({ 700: "7,79" });
    let positionen: PositionState[] = start;
    let steuerLautBeleg: SteuerLautBeleg = { ...halten };
    const steuerGehalten = { current: new Set([700]) };
    const saetze = saetzeDerPositionen(positionen, steuerLautBeleg, "netto")!;
    const f = {
      positionen,
      setPositionen: (up: PositionState[] | ((prev: PositionState[]) => PositionState[])) => {
        positionen = typeof up === "function" ? up(positionen) : up;
      },
      steuerLautBeleg,
      zusatzSaetze: [],
      setSteuerLautBeleg: (up: SteuerLautBeleg | ((prev: SteuerLautBeleg) => SteuerLautBeleg)) => {
        steuerLautBeleg = typeof up === "function" ? up(steuerLautBeleg) : up;
      },
      steuerGehalten,
      basis: "netto",
      reverseCharge: null,
      gesamt: "226,00",
      setGesamt: () => {},
      rest: 10_700,
      saetze,
      gross: 11_900,
      euroGross: 11_900,
      foreign: false,
      currencyCode: "EUR",
      readOnly: false,
      locked: false,
      setDirty: () => {},
      error: () => undefined,
      documentDate: "2026-09-15",
      serviceFrom: "",
      serviceTo: "",
      averageTaxRateApplies: false,
      setAverageTaxRateApplies: () => {},
      touch: () => () => {},
      parsed: saetze,
    } as unknown as DocumentFormState;
    const data = { lautBeleg: null, issues: [] } as unknown as Detail;
    const knopf = findeKnopf(BelegSummen({ f, data }), "Rest als Position");
    expect(knopf).not.toBeNull();
    const vorherDoc = globalThis.document;
    globalThis.document = { getElementById: () => null } as unknown as Document;
    try {
      knopf!.props.onClick!();
    } finally {
      globalThis.document = vorherDoc;
    }
    const [danach] = saetzeDerPositionen(positionen, steuerLautBeleg, "netto")!;
    // 226,00 € brutto zu 7 % sind 211,21 € netto + 14,79 € Steuer (oder 211,22 + 14,78), nicht 218,21 € netto + 7,79 € Steuer
    expect(danach!.net + danach!.tax).toBe(22_600);
    expect(danach!.tax).toBeGreaterThanOrEqual(1_478);
    expect(danach!.tax).toBeLessThanOrEqual(1_479);
  });

  it("Review #2463: eine von Hand eingetragene Steuer laut Beleg bleibt bei „Rest als Position“ fest", async () => {
    const { restErgaenzen } = await import("./-beleg-steuer-gehalten.ts");
    const [erste] = zweiZuSieben();
    const netto = wechsleBasis([erste!], "netto");
    // 7,79 € von Hand eingetragen (nicht in steuerGehalten): Rest 107,00 € geht ganz ins Netto, Steuer bleibt 7,79 €
    const ergebnis = restErgaenzen(netto, { 700: "7,79" }, new Set(), "226,00", 10_700, "netto", false);
    expect(ergebnis.freigegeben).toBeNull();
    expect(ergebnis.neu!.net).toBe(10_700);
    expect(ergebnis.steuer).toEqual({ 700: "7,79" });
    // Automatisch gehalten und Rest 108,00 € (Gesamt 227,00 €) geht netto glatt auf: 7,79 € wird ganz freigegeben
    const glatt = restErgaenzen(netto, { 700: "7,79" }, new Set([700]), "227,00", 10_800, "netto", false);
    expect(glatt.freigegeben).toBe(700);
    expect(glatt.neuGehalten).toBeNull();
    expect(glatt.steuer).toEqual({});
    expect(saetzeDerPositionen([...netto, glatt.neu!], glatt.steuer, "netto")).toEqual([{ taxRate: 700, net: 21_215, tax: 1_485, berechnet: 1_485 }]);
  });

  it("Review #2463: Wechsel auf Privatentnahme gibt eine festgehaltene Steuer des Satzes frei", () => {
    const [erste] = zweiZuSieben();
    expect(beruehrteSaetze(erste, { category: "privatentnahme" })).toEqual([700]);
  });

  it("Review #2463 Runde 2: Freigabe gehaltener Steuer ohne Rest erzeugt keine 0,00-€- oder negative Position", async () => {
    const { restErgaenzen } = await import("./-beleg-steuer-gehalten.ts");
    // Repro A: 2 × 59,50 € brutto zu 7 % → 111,22 € netto, gehaltene Steuer 7,78 €, gerechnet 7,79 €; Gesamt 119,01 € (Rest +1 ct)
    const p1 = aenderePosition({ ...neuePosition([], 700), category: "buero" }, { betrag: "59,50" }, "brutto");
    const p2 = aenderePosition(neuePosition([p1], 700), { betrag: "59,50" }, "brutto");
    const fallA = basisWechseln([p1, p2], {}, "brutto", "netto");
    expect(fallA.halten).toEqual({ 700: "7,78" });
    const ergebnisA = restErgaenzen(fallA.positionen, fallA.halten, new Set([700]), "119,01", 1, "netto", false);
    expect(ergebnisA.neu).toBeNull();
    expect(ergebnisA.freigegeben).toBe(700);
    expect(ergebnisA.neuGehalten).toBeNull();
    expect(saetzeDerPositionen(fallA.positionen, ergebnisA.steuer, "netto")).toEqual([{ taxRate: 700, net: 11_122, tax: 779, berechnet: 779 }]);

    // Repro B: 5 × 1,02 € brutto zu 19 % → 4,30 € netto, gehaltene Steuer 0,80 €, gerechnet 0,82 €; Gesamt 5,11 € (Rest +1 ct)
    const fuenf = Array.from({ length: 5 }, (_, i) =>
      aenderePosition({ ...neuePosition([], 1900), key: i + 1, category: "buero" }, { betrag: "1,02" }, "brutto"),
    );
    const fallB = basisWechseln(fuenf, {}, "brutto", "netto");
    expect(fallB.halten).toEqual({ 1900: "0,80" });
    const ergebnisB = restErgaenzen(fallB.positionen, fallB.halten, new Set([1900]), "5,11", 1, "netto", false);
    expect(ergebnisB.neu).toBeNull();
    expect(ergebnisB.neuGehalten).toBe(1900);
    expect(saetzeDerPositionen(fallB.positionen, ergebnisB.steuer, "netto")).toEqual([{ taxRate: 1900, net: 430, tax: 81, berechnet: 82 }]);
  });
});

describe("Leere Zeile beim Umschalten (#1975)", () => {
  it("Review #2463: Eine leere neue Zeile bleibt beim Wechsel auf netto leer und wird nicht gespeichert", () => {
    const [erste] = zweiZuSieben();
    const positionen = [erste!, neuePosition([erste!], 1900)];
    const netto = wechsleBasis(positionen, "netto");
    expect(netto.map((p) => p.betrag)).toEqual(["111,21", ""]);
    expect(positionenFuerSpeichern(netto, "netto")).toHaveLength(1);
    // Eine eingetippte Null ist ein Betrag: Sie bleibt und zählt
    const null0 = wechsleBasis([erste!, aenderePosition(neuePosition([erste!], 1900), { betrag: "0" }, "brutto")], "netto");
    expect(null0.map((p) => p.betrag)).toEqual(["111,21", "0,00"]);
  });
});
