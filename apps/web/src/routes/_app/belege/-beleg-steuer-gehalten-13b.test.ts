import type { SelfAssessedTax } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { aenderePosition, type Basis, neuePosition, type PositionState, saetzeDerPositionen, type SteuerLautBeleg } from "./-beleg-positionen.ts";
import { documentActions } from "./-beleg-zustand.ts";

// Die Server-Funktion liest beim Import die Umgebung; die Aktionen der Maske rufen sie nicht auf
vi.mock("../../../server/functions/documents.ts", () => ({ saveDocument: vi.fn() }));

// § 13b und Erwerb nach dem Umschalten brutto ↔ netto: Aus 0 % wird 19 %. Eine Steuer, die Haben für 19 % festgehalten hat,
// gehörte danach zu anderen Beträgen

/** Position mit Bruttobetrag und Satz */
const brutto = (betrag: string, taxRate: number) => aenderePosition({ ...neuePosition([], taxRate), category: "buero" }, { betrag }, "brutto");

/** 20,06 € netto zu 19 %: brutto 3,80 € Steuer, aus dem Netto gerechnet 3,81 €; beim Umschalten hält Haben 3,80 € fest */
const zweiZuNeunzehn = () => [brutto("11,93", 1900), brutto("11,93", 1900)];

/** Die Aktionen der Maske auf einem Stand ohne React; die Setter schreiben ihn wie useState fort */
function maske(positionen: PositionState[], eingetragen: SteuerLautBeleg = {}) {
  const stand = { positionen, basis: "brutto" as Basis, steuerLautBeleg: eingetragen, reverseCharge: null as SelfAssessedTax | null };
  const steuerGehalten = { current: new Set<number>() };
  const setter =
    <K extends keyof typeof stand>(feld: K) =>
    (wert: (typeof stand)[K] | ((vorher: (typeof stand)[K]) => (typeof stand)[K])) => {
      stand[feld] = typeof wert === "function" ? wert(stand[feld]) : wert;
    };
  const aktionen = () =>
    documentActions(
      { supplierUstId: "ATU12345678", setReverseCharge: setter("reverseCharge"), setSteuerOffen: () => {} } as unknown as DocumentFields,
      {
        ...stand,
        steuerGehalten,
        setPositionen: setter("positionen"),
        setBasis: setter("basis"),
        setSteuerLautBeleg: setter("steuerLautBeleg"),
        setDirty: () => {},
      } as unknown as DocumentRows,
      [],
    );
  return {
    stand,
    umschalten: (basis: Basis) => aktionen().chooseBasis(basis),
    betrag: (platz: number, betrag: string) => aktionen().updatePosition(stand.positionen[platz]!.key, { betrag }),
    waehlen: (value: SelfAssessedTax | null) => aktionen().chooseReverseCharge(value),
    summen: () => saetzeDerPositionen(stand.positionen, stand.steuerLautBeleg, stand.basis),
  };
}

describe.each<SelfAssessedTax>(["eu", "drittland", "bau", "ig_erwerb"])("Festgehaltene Steuer nach „%s“ an und wieder ab", (art) => {
  it("mit einer Position zu 0 % rechnet Haben die Steuer wieder aus dem ganzen Netto", () => {
    const f = maske([...zweiZuNeunzehn(), brutto("100,00", 0)]);
    f.umschalten("netto");
    expect(f.stand.steuerLautBeleg).toEqual({ 1900: "3,80" });
    f.waehlen(art);
    f.waehlen(null);
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 12_006, tax: 2_281, berechnet: 2_281 }]);
  });

  it("ohne Position zu 0 % ändert sich kein Betrag, die festgehaltene Steuer bleibt", () => {
    const f = maske(zweiZuNeunzehn());
    f.umschalten("netto");
    f.waehlen(art);
    f.waehlen(null);
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 2_006, tax: 380, berechnet: 381 }]);
    // Weiter von Haben festgehalten: Ändert sich danach ein Betrag, folgt die Steuer wieder
    f.betrag(0, "100,00");
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 11_003, tax: 2_091, berechnet: 2_091 }]);
  });

  it("eine von Hand eingetragene Steuer laut Beleg bleibt, auch neben einer Position zu 0 %", () => {
    const f = maske([...zweiZuNeunzehn(), brutto("100,00", 0)], { 1900: "3,79" });
    f.umschalten("netto");
    f.waehlen(art);
    f.waehlen(null);
    expect(f.stand.steuerLautBeleg).toEqual({ 1900: "3,79" });
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 12_006, tax: 379, berechnet: 2_281 }]);
  });
});

describe("Festgehaltene Steuer bei § 13b: nur der Satz, dessen Beträge sich ändern", () => {
  it("die festgehaltene Steuer zu 7 % bleibt, wenn aus 0 % 19 % wird", () => {
    // 119,00 € und 107,00 € brutto zu 7 %: 14,79 € Steuer, aus dem Netto gerechnet 14,78 €
    const f = maske([brutto("119,00", 700), brutto("107,00", 700), brutto("100,00", 0)]);
    f.umschalten("netto");
    expect(f.stand.steuerLautBeleg).toEqual({ 700: "14,79" });
    f.waehlen("eu");
    f.waehlen(null);
    expect(f.stand.steuerLautBeleg).toEqual({ 700: "14,79" });
    expect(f.summen()).toEqual([
      { taxRate: 1900, net: 10_000, tax: 1_900, berechnet: 1_900 },
      { taxRate: 700, net: 21_121, tax: 1_479, berechnet: 1_478 },
    ]);
  });

  it.each([
    { zeile: "leere Zeile", position: () => neuePosition([], 0) },
    { zeile: "Zeile nur mit Beschreibung", position: () => ({ ...neuePosition([], 0), description: "Versand" }) },
    { zeile: "Zeile über 0,00 €", position: () => ({ ...brutto("0,00", 0), description: "Versand" }) },
  ])("eine $zeile zu 0 % ändert keinen Betrag und gibt nichts frei", ({ position }) => {
    const f = maske([...zweiZuNeunzehn(), position()]);
    f.umschalten("netto");
    f.waehlen("eu");
    f.waehlen(null);
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 2_006, tax: 380, berechnet: 381 }]);
  });

  it("auch eine Gutschrift zu 0 % gibt die festgehaltene Steuer frei", () => {
    const f = maske([...zweiZuNeunzehn(), brutto("-10,00", 0)]);
    f.umschalten("netto");
    f.waehlen("eu");
    f.waehlen(null);
    // 20,06 € − 10,00 € = 10,06 € netto, zu 19 % 1,91 €
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 1_006, tax: 191, berechnet: 191 }]);
  });

  it("von § 13b auf Erwerb gewechselt bleibt es bei der gerechneten Steuer", () => {
    const f = maske([...zweiZuNeunzehn(), brutto("100,00", 0)]);
    f.umschalten("netto");
    f.waehlen("eu");
    f.waehlen("ig_erwerb");
    f.waehlen(null);
    expect(f.summen()).toEqual([{ taxRate: 1900, net: 12_006, tax: 2_281, berechnet: 2_281 }]);
  });
});
