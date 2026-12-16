import { describe, expect, it } from "vitest";
import { sheetFieldKey, COMBOBOX_LIMIT, defaultRow, listKey, moveActive, sameEntry, searchOptions, matchRanges } from "./combobox.ts";

interface Kunde {
  name: string;
  nummer: string | null;
  ort: string;
}

const felder = (k: Kunde) => [k.name, k.nummer, k.ort];
const kunde = (name: string, nummer: string | null, ort: string): Kunde => ({ name, nummer, ort });

const KUNDEN = [
  kunde("Rheinpixel GmbH", "10003", "Köln"),
  kunde("Nordwerk Software GmbH", "10001", "Hamburg"),
  kunde("Müller & Söhne OHG", null, "Regensburg"),
];

const namen = (query: string, items = KUNDEN) => searchOptions(items, query, felder).hits.map((k) => k.name);

describe("searchOptions", () => {
  it("zeigt ohne Eingabe alles in der gegebenen Reihenfolge", () => {
    expect(namen("")).toEqual(["Rheinpixel GmbH", "Nordwerk Software GmbH", "Müller & Söhne OHG"]);
    expect(namen("   ")).toHaveLength(3);
  });

  it("findet nach Name, Nummer und Ort", () => {
    expect(namen("nordw")).toEqual(["Nordwerk Software GmbH"]);
    expect(namen("10003")).toEqual(["Rheinpixel GmbH"]);
    expect(namen("hamburg")).toEqual(["Nordwerk Software GmbH"]);
  });

  it("verlangt jedes Wort, in beliebiger Reihenfolge und über Felder hinweg", () => {
    expect(namen("köln rhein")).toEqual(["Rheinpixel GmbH"]);
    expect(namen("rhein hamburg")).toEqual([]);
  });

  it("ignoriert Groß- und Kleinschreibung, Umlaute und ß", () => {
    expect(namen("MÜLLER")).toEqual(["Müller & Söhne OHG"]);
    expect(namen("muller")).toEqual(["Müller & Söhne OHG"]);
    expect(namen("koln")).toEqual(["Rheinpixel GmbH"]);
    const strasse = [kunde("Maß GmbH", null, "Weißenburg")];
    expect(namen("mass", strasse)).toEqual(["Maß GmbH"]);
    expect(namen("weiss", strasse)).toEqual(["Maß GmbH"]);
  });

  it("findet den angezeigten Text wieder, mit dem Trenner zwischen den Feldern", () => {
    expect(namen("Rheinpixel GmbH · Köln")).toEqual(["Rheinpixel GmbH"]);
  });

  it("stellt Treffer am Anfang des ersten Felds nach vorn, sonst bleibt die Reihenfolge", () => {
    const items = [kunde("Alpha Hamburg", null, ""), kunde("Hamburg Hafen", null, ""), kunde("Beta Hamburg", null, "")];
    expect(namen("hamburg", items)).toEqual(["Hamburg Hafen", "Alpha Hamburg", "Beta Hamburg"]);
  });

  it("stellt eine genau passende Nummer nach vorn", () => {
    const items = [kunde("Kunde 1200", "7", ""), kunde("Zuletzt", "1200", "")];
    expect(namen("1200", items)).toEqual(["Zuletzt", "Kunde 1200"]);
  });

  it("begrenzt die Treffer und nennt die Gesamtzahl", () => {
    const viele = Array.from({ length: 800 }, (_, i) => kunde(`Kunde ${i}`, String(i), "Köln"));
    const { hits, total } = searchOptions(viele, "köln", felder);
    expect(hits).toHaveLength(COMBOBOX_LIMIT);
    expect(total).toBe(800);
  });

  it("nennt ohne Treffer null", () => {
    expect(searchOptions(KUNDEN, "gibtesnicht", felder)).toEqual({ hits: [], total: 0 });
  });
});

describe("sameEntry", () => {
  it("vergleicht wie die Suche, ohne Rand und Schreibweise", () => {
    expect(sameEntry("  Müller Beratung ", "muller beratung")).toBe(true);
    expect(sameEntry("Beratung", "Beratung Softwarearchitektur")).toBe(false);
  });

  it("zählt Leerzeichen im Text nicht mehrfach", () => {
    expect(sameEntry("Beratung  Software", "Beratung Software")).toBe(true);
  });

  it("nennt leere Texte nicht gleich", () => {
    expect(sameEntry("", "  ")).toBe(false);
  });
});

describe("defaultRow", () => {
  const auswahl = { freeText: false, typed: false, text: "", selectedRow: -1, rows: 4 };

  it("zeigt nach dem Öffnen den gewählten Eintrag, ohne einen zu erfinden", () => {
    expect(defaultRow({ ...auswahl, selectedRow: 2, text: "Rheinpixel GmbH" })).toBe(2);
    expect(defaultRow(auswahl)).toBe(-1);
    // Der gewählte Eintrag steht außerhalb der begrenzten Liste
    expect(defaultRow({ ...auswahl, text: "Rheinpixel GmbH" })).toBe(-1);
  });

  it("nimmt beim Tippen den ersten Treffer, auch neben dem gewählten Eintrag", () => {
    expect(defaultRow({ ...auswahl, typed: true, text: "rhein" })).toBe(0);
    expect(defaultRow({ ...auswahl, typed: true, text: "rhein", selectedRow: 1 })).toBe(0);
  });

  it("wählt in einem geleerten Feld nichts", () => {
    expect(defaultRow({ ...auswahl, typed: true, text: "   ", selectedRow: 1 })).toBe(-1);
  });

  it("bleibt ohne Treffer und bei freier Eingabe ohne Vorgabe", () => {
    expect(defaultRow({ ...auswahl, typed: true, text: "xyz", rows: 0 })).toBe(-1);
    expect(defaultRow({ ...auswahl, freeText: true, typed: true, text: "Beratung" })).toBe(-1);
  });
});

describe("moveActive", () => {
  it("geht aus dem Feld heraus zum ersten oder letzten Eintrag", () => {
    expect(moveActive(-1, 3, "ArrowDown")).toBe(0);
    expect(moveActive(-1, 3, "ArrowUp")).toBe(2);
  });

  it("läuft an den Enden herum", () => {
    expect(moveActive(2, 3, "ArrowDown")).toBe(0);
    expect(moveActive(0, 3, "ArrowUp")).toBe(2);
  });

  it("bleibt ohne Einträge außerhalb der Liste", () => {
    expect(moveActive(-1, 0, "ArrowDown")).toBe(-1);
    expect(moveActive(-1, 0, "ArrowUp")).toBe(-1);
  });
});

describe("listKey", () => {
  // Offene Liste mit drei Treffern und zwei Aktionen der Fußzeile dahinter, der zweite Treffer aktiv
  const offen = { open: true, active: 1, rows: 5, actionsFrom: 3, commitOnTab: true };
  const zu = { ...offen, open: false };

  it("öffnet mit den Pfeilen eine geschlossene Liste und bewegt in einer offenen", () => {
    expect(listKey("ArrowDown", false, zu)).toEqual({ action: "open", prevent: true });
    expect(listKey("ArrowUp", false, zu)).toEqual({ action: "open", prevent: true });
    expect(listKey("ArrowDown", false, offen)).toEqual({ action: "move", row: 2, prevent: true });
    expect(listKey("ArrowUp", false, { ...offen, active: 0 })).toEqual({ action: "move", row: 4, prevent: true });
  });

  it("geht mit Pfeil runter vom letzten Treffer in die Fußzeile und von deren Ende wieder zum ersten Treffer", () => {
    expect(listKey("ArrowDown", false, { ...offen, active: 2 })).toEqual({ action: "move", row: 3, prevent: true });
    expect(listKey("ArrowDown", false, { ...offen, active: 3 })).toEqual({ action: "move", row: 4, prevent: true });
    expect(listKey("ArrowDown", false, { ...offen, active: 4 })).toEqual({ action: "move", row: 0, prevent: true });
    expect(listKey("ArrowUp", false, { ...offen, active: 3 })).toEqual({ action: "move", row: 2, prevent: true });
  });

  it("erreicht ohne Treffer gleich die Aktion", () => {
    const empty = { ...offen, active: -1, rows: 1, actionsFrom: 0 };
    expect(listKey("ArrowDown", false, empty)).toEqual({ action: "move", row: 0, prevent: true });
    expect(listKey("Tab", false, { ...empty, active: 0 })).toBeNull();
  });

  it("lässt Pos1, Ende und Bild auf und ab im Feld: Sie bewegen die Einfügemarke", () => {
    for (const key of ["Home", "End", "PageUp", "PageDown"]) expect(listKey(key, false, offen)).toBeNull();
  });

  it("öffnet mit Alt+Pfeil runter und schließt mit Alt+Pfeil hoch, offen oder nicht", () => {
    for (const liste of [offen, zu]) {
      expect(listKey("ArrowDown", true, liste)).toEqual({ action: "open", prevent: true });
      expect(listKey("ArrowUp", true, liste)).toEqual({ action: "close", prevent: true });
    }
  });

  it("übernimmt mit Enter die aktive Zeile oder löst die Aktion aus; ohne aktive schließt es; beides schickt das Formular nicht ab", () => {
    expect(listKey("Enter", false, offen)).toEqual({ action: "commit", row: 1, prevent: true });
    expect(listKey("Enter", false, { ...offen, active: 3 })).toEqual({ action: "commit", row: 3, prevent: true });
    expect(listKey("Enter", false, { ...offen, active: -1 })).toEqual({ action: "close", prevent: true });
  });

  it("schließt mit Escape und reicht die Taste nicht weiter, etwa an einen Dialog", () => {
    expect(listKey("Escape", false, offen)).toEqual({ action: "close", prevent: true, stop: true });
  });

  it("übernimmt mit Tab nur mit commitOnTab, nur eine aktive Zeile und nie eine Aktion", () => {
    expect(listKey("Tab", false, offen)).toEqual({ action: "commit", row: 1, prevent: false });
    expect(listKey("Tab", false, { ...offen, commitOnTab: false })).toBeNull();
    expect(listKey("Tab", false, { ...offen, active: -1 })).toBeNull();
    expect(listKey("Tab", false, { ...offen, active: 3 })).toBeNull();
    expect(listKey("Tab", false, { ...offen, active: 4 })).toBeNull();
  });

  it("lässt bei geschlossener Liste Enter, Escape und Tab durch, ebenso andere Tasten", () => {
    for (const key of ["Enter", "Escape", "Tab"]) expect(listKey(key, false, zu)).toBeNull();
    expect(listKey("a", false, offen)).toBeNull();
  });
});

describe("sheetFieldKey: Feld am Handy, das nur das Blatt öffnet", () => {
  const noMod = { alt: false, ctrl: false, meta: false };

  it("öffnet mit einem Zeichen und beginnt die Suche damit", () => {
    expect(sheetFieldKey("N", noMod)).toEqual({ char: "N" });
    expect(sheetFieldKey("ä", noMod)).toEqual({ char: "ä" });
  });

  it("öffnet mit Pfeilen, Enter und Leertaste ohne Zeichen, wie die Auswahl", () => {
    expect(sheetFieldKey("ArrowDown", noMod)).toEqual({});
    expect(sheetFieldKey("ArrowUp", { ...noMod, alt: true })).toEqual({});
    expect(sheetFieldKey("Enter", noMod)).toEqual({});
    expect(sheetFieldKey(" ", noMod)).toEqual({});
  });

  it("lässt Tab und Kürzel mit Strg oder Befehlstaste durch", () => {
    expect(sheetFieldKey("Tab", noMod)).toBeNull();
    expect(sheetFieldKey("a", { ...noMod, ctrl: true })).toBeNull();
    expect(sheetFieldKey("v", { ...noMod, meta: true })).toBeNull();
  });
});

describe("matchRanges", () => {
  it("findet das Getippte im Namen, auch mit Umlaut, ß und anderer Schreibung", () => {
    expect(matchRanges("Hofbräu Events GmbH", "bra")).toEqual([[3, 6]]);
    expect(matchRanges("Kaffeerösterei Brandt", "BRA")).toEqual([[15, 18]]);
    expect(matchRanges("Musterstraße 12", "strasse")).toEqual([[6, 12]]);
  });

  it("nimmt ein ß ganz, auch wenn nur sein erstes s getippt ist", () => {
    expect(matchRanges("Maß", "mas")).toEqual([[0, 3]]);
  });

  it("zeigt jedes Wort der Suche an seiner ersten Stelle, sortiert und zusammengelegt", () => {
    expect(matchRanges("Elbe Verlag GmbH", "gmbh elbe")).toEqual([
      [0, 4],
      [12, 16],
    ]);
    expect(matchRanges("Brandner", "bran rand")).toEqual([[0, 5]]);
  });

  it("gibt nichts zurück für eine leere Suche oder ein Wort, das nur in anderen Feldern steht", () => {
    expect(matchRanges("Atelier Fuchs", "  ")).toEqual([]);
    expect(matchRanges("Atelier Fuchs", "Bremen")).toEqual([]);
  });

  it("schneidet kein Zeichen außerhalb der Grundebene", () => {
    expect(matchRanges("🍰 Café", "cafe")).toEqual([[3, 7]]);
  });

  it("nimmt ein zerlegtes Zeichen samt Akzent, etwa „é“ als e und U+0301 aus einer E-Rechnung", () => {
    expect(matchRanges("Café Bar", "cafe")).toEqual([[0, 5]]);
    expect(matchRanges("Müller GmbH", "mu")).toEqual([[0, 3]]);
  });

  it("markiert wie die Suche auch Namen, deren Kleinschreibung vom Wortende abhängt (griechisches Schluss-Sigma)", () => {
    expect(matchRanges("ΝΙΚΟΣ", "ΝΙΚΟΣ")).toEqual([[0, 5]]);
    expect(matchRanges("Νίκος Παπαδόπουλος", "νικος")).toEqual([[0, 5]]);
  });
});
