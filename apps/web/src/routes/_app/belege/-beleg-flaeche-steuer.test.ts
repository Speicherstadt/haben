import { flaecheIssues, verweisIssues } from "@haben/core";
import { expect, it, vi } from "vitest";
import { betraegeDerEingabe, positionenDerEingabe } from "../../../server/modules/belege/beleg-eingabe.ts";
import { documentInputSchema } from "../../../server/modules/belege/beleg-schema.ts";
import { flaecheAendern } from "./-beleg-flaeche.ts";
import { aenderePositionen, type Basis, neuePosition } from "./-beleg-positionen.ts";
import { abgeschickt, erfasst, oeffne, type Zeile } from "./-beleg-steuer-testhilfe.ts";

// beleg-eingabe.ts rechnet ohne Datenbank, lädt über positionen.ts aber den Client
vi.mock("../../../server/db/index.ts", () => ({ db: {}, schema: {} }));

/** Netto und Steuer je Position, wie saveDocument sie speichert; an einem Problem bräche schreibePositionen ab */
function gespeichert(...beleg: Parameters<typeof abgeschickt>) {
  const input = documentInputSchema.parse(abgeschickt(...beleg).eingabe);
  const positionen = positionenDerEingabe(input, betraegeDerEingabe(input));
  expect([...verweisIssues(positionen), ...flaecheIssues(positionen)]).toEqual([]);
  return positionen.map((p) => [p.category, p.net, p.tax]);
}

const HALB = { parentId: 1, allocation: { kind: "area", business: 20_000, total: 40_000 } } as const;

it.each<Basis>(["brutto", "netto"])("Privatanteil nach Fläche teilt die Steuer laut Beleg (%s)", (basis) => {
  const [miete, anteil] = erfasst([["miete", 14_000, 2_660, 1900, "50"]], basis);
  expect(gespeichert([miete!, { ...anteil!, ...flaecheAendern({ business: "20", total: "40" }) }], { 1900: "20,00" }, basis)).toEqual([
    ["miete", 7_000, 1_000],
    ["privatentnahme", 7_000, 1_000],
  ]);
});

it("lässt sich mit Plus und Minus im Satz und 0,00 € laut Beleg als Entwurf speichern", () => {
  const miete = erfasst([["miete", 10_000, 1_900, 1900, "50"]], "netto").map((p) =>
    p.parentKey === null ? p : { ...p, ...flaecheAendern({ business: "20", total: "40" }) },
  );
  const gutschrift = erfasst([["telefon", -5_000, -950, 1900, ""]], "netto");
  expect(gespeichert([...miete, ...gutschrift], { 1900: "0,00" }, "netto")).toEqual([
    ["miete", 5_000, 634],
    ["privatentnahme", 5_000, 633],
    ["telefon", -5_000, -1_267],
  ]);
});

it("die Steuer eines zweiten Satzes zählt bei der Fläche nicht mit", () => {
  const miete = erfasst([["miete", 14_000, 2_660, 1900, "50"]], "netto").map((p) =>
    p.parentKey === null ? p : { ...p, ...flaecheAendern({ business: "20", total: "40" }) },
  );
  const buero = erfasst([["buero", 10_000, 700, 700, ""]], "netto");
  expect(gespeichert([...miete, ...buero], { 1900: "20,00" }, "netto")).toEqual([
    ["miete", 7_000, 1_000],
    ["privatentnahme", 7_000, 1_000],
    ["buero", 10_000, 700],
  ]);
});

it("kommt zu einer gespeicherten Fläche eine Position dazu, folgt der Privatanteil der neuen Steuer der Miete", () => {
  // 1.000,00 € Miete mit 189,00 € laut Beleg, dann 200,00 € Telefon und 227,00 €: 227,00 € × 1.000 / 1.200 = 189,17 €
  const zeilen: readonly Zeile[] = [
    ["miete", 50_000, 9_450],
    ["privatentnahme", 50_000, 9_450],
  ];
  const { positionen } = oeffne(zeilen, "brutto", [{}, HALB]);
  const telefon = { ...neuePosition(positionen, 1900), category: "telefon" as const };
  const neu = aenderePositionen([...positionen, telefon], telefon.key, { betrag: "238,00" }, "brutto");
  expect(gespeichert(neu, { 1900: "227,00" }, "brutto")).toEqual([
    ["miete", 50_000, 9_458],
    ["privatentnahme", 50_000, 9_459],
    ["telefon", 20_000, 3_783],
  ]);
});

it.each<Basis>(["brutto", "netto"])("die Fläche lässt sich neben einem früher geteilten Privatanteil ändern (%s)", (basis) => {
  // Zweimal 1.000,00 € mit 300,00 € laut Beleg, geteilt nach der gerechneten Steuer. Mit 24 von 40 qm: 40 % von 150,00 €
  const zeilen: readonly Zeile[] = [
    ["miete", 50_000, 5_500],
    ["privatentnahme", 50_000, 9_500],
    ["telefon", 50_000, 5_500],
    ["privatentnahme", 50_000, 9_500],
  ];
  const { positionen, steuer } = oeffne(zeilen, basis, [{}, HALB, {}, { parentId: 3 }]);
  const neu = aenderePositionen(positionen, positionen[1]!.key, flaecheAendern({ business: "24", total: "40" }), basis);
  expect(gespeichert(neu, steuer, basis)[1]).toEqual(["privatentnahme", 40_000, 6_000]);
});

it("die Fläche lässt sich neben einer eigenen Privatentnahme ändern, die ihre gespeicherte Steuer behält", () => {
  // 28,00 € laut Beleg, 5,71 € davon stehen an der Privatentnahme fest: Der Miete bleiben 22,29 €, 40 % davon sind 8,92 €
  const zeilen: readonly Zeile[] = [
    ["miete", 5_000, 1_114],
    ["privatentnahme", 5_000, 1_115],
    ["privatentnahme", 4_000, 571],
  ];
  const { positionen, steuer } = oeffne(zeilen, "netto", [{}, HALB, {}]);
  const neu = aenderePositionen(positionen, positionen[1]!.key, flaecheAendern({ business: "24", total: "40" }), "netto");
  expect(gespeichert(neu, steuer, "netto")).toEqual([
    ["miete", 6_000, 1_337],
    ["privatentnahme", 4_000, 892],
    ["privatentnahme", 4_000, 571],
  ]);
});
