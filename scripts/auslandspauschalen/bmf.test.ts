import { describe, expect, it } from "vitest";
import { parseUebersicht } from "./bmf.ts";

// Ausschnitt in der Form von `pdftotext -layout` aus den Schreiben 2020 bis 2026: Umbrüche in Namen und über den Seitenwechsel
const kopf = (seite: string) => `${seite}
        Übersicht über die ab 1. Januar 2026 geltenden Pauschbeträge für
     Verpflegungsmehraufwendungen und Übernachtungskosten im Ausland
            Land                  mindestens        einer   tungskosten
                                        €              €                €`;

const TEXT = `Fettdruck kennzeichnet die Änderungen gegenüber der Übersicht ab 1. Januar 2025.
${kopf("")}
Finnland                                 54             36              171
Frankreich
–      Paris sowie die                   58             39              159
Departments 77, 78, 91 bis 95
–      im Übrigen                        53             36              105
Korea, Demokratische                     28             19              92
Volksrepublik
Korea, Republik                          48             32              108
Vereinigte Arabische Emirate             65             44              156
Vereinigte Staaten von Amerika
(USA)
-      Atlanta                           77             52              182
–      im Übrigen                        59             40              182
Vereinigtes Königreich von
Großbritannien und Nordirland

                                                                                          8
${kopf("")}
–     London                             66             44              163
–     im Übrigen                         52             35              99
Zypern                                   42             28              125

                                                                                          9
`;

describe("Übersicht des BMF-Schreibens zu den Auslandsreisen", () => {
  it("liest Länder, Orte und umgebrochene Namen, Beträge in Cent ohne Übernachtung", () => {
    const { ab, zeilen } = parseUebersicht(TEXT);
    expect(ab).toBe(2026);
    expect(zeilen).toEqual([
      { land: "Finnland", ganztag: 5400, teil: 3600 },
      { land: "Frankreich", ort: "Paris sowie die Departments 77, 78, 91 bis 95", ganztag: 5800, teil: 3900 },
      { land: "Frankreich", ort: "im Übrigen", ganztag: 5300, teil: 3600 },
      { land: "Korea, Demokratische Volksrepublik", ganztag: 2800, teil: 1900 },
      { land: "Korea, Republik", ganztag: 4800, teil: 3200 },
      { land: "Vereinigte Arabische Emirate", ganztag: 6500, teil: 4400 },
      { land: "Vereinigte Staaten von Amerika (USA)", ort: "Atlanta", ganztag: 7700, teil: 5200 },
      { land: "Vereinigte Staaten von Amerika (USA)", ort: "im Übrigen", ganztag: 5900, teil: 4000 },
      { land: "Vereinigtes Königreich von Großbritannien und Nordirland", ort: "London", ganztag: 6600, teil: 4400 },
      { land: "Vereinigtes Königreich von Großbritannien und Nordirland", ort: "im Übrigen", ganztag: 5200, teil: 3500 },
      { land: "Zypern", ganztag: 4200, teil: 2800 },
    ]);
  });

  it("bricht ab, statt eine Zeile falsch zuzuordnen", () => {
    expect(() => parseUebersicht(TEXT.replace("Frankreich\n", ""))).toThrow(/Ort ohne Land/);
    // Voller Tag kleiner als An- und Abreisetag: eine verrutschte Spalte
    expect(() => parseUebersicht(TEXT.replace(/Finnland\s+54/, "Finnland  34"))).toThrow(/Unplausible/);
    expect(() => parseUebersicht("keine Übersicht")).toThrow(/Titel/);
  });
});
