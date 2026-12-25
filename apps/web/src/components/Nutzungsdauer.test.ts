import type { AfaEintrag } from "@haben/core";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afaSuche, Nutzungsdauer, passendeStichworte, uebernimmtSofort } from "./Nutzungsdauer.tsx";

/* Suche in der AfA-Tabelle am Feld „Nutzungsdauer in Jahren“ (#2162) */

const nummern = (text: string) => afaSuche(text).hits.map((e) => e.nr);
const eintrag = (nr: string): AfaEintrag =>
  afaSuche("")
    .hits.concat(afaSuche(nr).hits)
    .find((e) => e.nr === nr)!;

describe("In der AfA-Tabelle suchen", () => {
  it("findet nach dem Namen, auch in der Einzahl und ohne Umlaut", () => {
    expect(nummern("Anhänger")).toEqual(["4.2.6"]);
    expect(nummern("Fahrrad")).toEqual(["4.2.2"]);
    expect(nummern("kuhlschrank")).toEqual(["7.7"]);
    expect(nummern("Bohrmaschine mobil")).toEqual(["5.3.2"]);
  });

  it("findet über das Register der Tabelle und über gebräuchliche Namen", () => {
    expect(nummern("Drucker")).toEqual(["6.14.3.2"]);
    expect(nummern("Handy")).toEqual(["6.13.2.2"]);
    expect(nummern("E-Bike")).toEqual(["4.2.2"]);
  });

  it("ein genau getipptes Stichwort steht vor Namen, die nur so beginnen oder es enthalten", () => {
    expect(nummern("Auto")[0]).toBe("4.2.1");
    expect(nummern("Tresor")).toEqual(["6.19.2", "6.19.3"]);
    expect(nummern("Regal")).toEqual(["6.1", "6.2", "6.15", "3.5"]);
  });

  it.each([
    ["Regale", ["6.1", "6.2", "6.15"]],
    ["Schreibtische", ["6.15"]],
    ["Bürostühle", ["6.15"]],
    ["Handys", ["6.13.2.2"]],
    ["Smartphones", ["6.13.2.2"]],
    ["E-Bikes", ["4.2.2"]],
    ["Ebike", ["4.2.2"]],
    ["Lastenräder", ["4.2.2"]],
    ["LKWs", ["4.2.3"]],
    ["Autos", ["4.2.1"]],
    ["Tablets", ["6.14.3.2"]],
    ["Beamer", ["6.14.6"]],
    ["Schreibtisch", ["6.15"]],
    ["Lkw", ["4.2.3"]],
  ])("findet „%s“, auch in der Mehrzahl", (wort, soll) => {
    expect(nummern(wort).slice(0, soll.length)).toEqual(soll);
  });

  it("die Mehrzahl eines Stichworts steht vor zusammengesetzten Wörtern", () => {
    expect(nummern("Schränke")[0]).toBe("6.15");
    expect(nummern("Schränke").length).toBeGreaterThan(1);
    expect(passendeStichworte(eintrag("6.15"), "Schränke")).toEqual(["Schrank"]);
  });

  it("findet den Monitor am Computer und unter den Videogeräten", () => {
    expect(nummern("Monitor").slice(0, 2)).toEqual(["6.14.3.2", "6.14.4"]);
  });

  it("findet nach der Nummer der Tabelle", () => {
    expect(nummern("4.2.6")).toEqual(["4.2.6"]);
  });

  it("nennt nur die Stichwörter, die zur Suche passen", () => {
    expect(passendeStichworte(eintrag("6.14.3.2"), "druck")).toEqual(["Drucker"]);
    expect(passendeStichworte(eintrag("4.2.6"), "anh")).toEqual([]);
    expect(passendeStichworte(eintrag("6.14.3.2"), "")).toEqual([]);
  });
});

describe("Die Wahl überschreibt keinen selbst eingetragenen Wert", () => {
  const anhaenger = eintrag("4.2.6");

  it("füllt ein leeres Feld", () => {
    expect(uebernimmtSofort("", "transport", null)).toBe(true);
    expect(uebernimmtSofort("  ", "sonstiges", null)).toBe(true);
  });

  it("ersetzt den Vorschlag der Art und den der vorigen Wahl", () => {
    expect(uebernimmtSofort("6", "kfz", null)).toBe(true);
    expect(uebernimmtSofort("13", "buero", null)).toBe(true);
    expect(uebernimmtSofort("11", "transport", anhaenger)).toBe(true);
    expect(uebernimmtSofort("11,0", "transport", anhaenger)).toBe(true);
  });

  it("lässt jeden anderen Wert stehen, auch einen noch ungültigen", () => {
    expect(uebernimmtSofort("8", "kfz", null)).toBe(false);
    expect(uebernimmtSofort("11", "transport", null)).toBe(false);
    expect(uebernimmtSofort("6", "sonstiges", null)).toBe(false);
    expect(uebernimmtSofort("9", "transport", anhaenger)).toBe(false);
    expect(uebernimmtSofort("acht", "transport", anhaenger)).toBe(false);
  });
});

describe("Das Feld", () => {
  const markup = (weitere: object) => renderToStaticMarkup(createElement(Nutzungsdauer, { kind: "sonstiges", years: "5", onYears: () => {}, ...weitere }));

  it("gesperrt nur mit der Nutzungsdauer, ohne Suche", () => {
    expect(markup({ disabled: true })).toMatch(/<input[^>]* disabled=""/);
    expect(markup({ disabled: true })).not.toContain("Eintrag in der AfA-Tabelle");
    expect(markup({})).not.toMatch(/ disabled=""/);
    expect(markup({})).toContain("Eintrag in der AfA-Tabelle");
  });

  it("zeigt den Fehler am Feld", () => {
    const mitFehler = markup({ error: "Trag die Nutzungsdauer ein." });
    expect(mitFehler).toContain("Trag die Nutzungsdauer ein.");
    expect(mitFehler).toMatch(/<input[^>]* aria-invalid="true"/);
  });
});
