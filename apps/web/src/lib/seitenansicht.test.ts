import { DEFAULT_LABELS } from "@speicherstadt/pdf/viewer";
import { describe, expect, it } from "vitest";
import { SEITEN_MELDUNG } from "./belegseiten.ts";
import { alsInfo, bildInfo, fehlerKarte, fundMarke, SEITEN_WOERTER, seitenFehler } from "./seitenansicht.ts";

/* Was Haben dem Viewer aus @speicherstadt/pdf mitgibt (#2155). Alle Daten sind erfunden. */

describe("Wörter der Seitenansicht", () => {
  it("hat jedes Wort des Viewers auf Deutsch: Fehlt eines, stünde es englisch da", () => {
    expect(Object.keys(SEITEN_WOERTER).sort()).toEqual(Object.keys(DEFAULT_LABELS).sort());
    for (const [name, wort] of Object.entries(SEITEN_WOERTER)) {
      if (typeof wort === "string") expect(wort, name).not.toBe(DEFAULT_LABELS[name as keyof typeof DEFAULT_LABELS]);
    }
  });

  it("nennt Seite, Treffer und Zoom wie Haben", () => {
    expect(SEITEN_WOERTER.pageCount(12)).toBe("von 12");
    expect(SEITEN_WOERTER.pageImage(2, 12)).toBe("Seite 2 von 12");
    expect(SEITEN_WOERTER.matchStatus(3, 12, false)).toBe("3 von 12");
    expect(SEITEN_WOERTER.matchStatus(3, 1000, true)).toBe("3 von 1000+");
    expect(SEITEN_WOERTER.zoomValue(125)).toBe("125 %");
    expect(SEITEN_WOERTER.pageError(4)).toBe("Seite 4 lässt sich nicht darstellen.");
  });
});

describe("Karte statt der Seiten", () => {
  it("bietet nach einer Störung oder bei Auslastung einen neuen Versuch, sonst liegt es an der Datei", () => {
    expect(fehlerKarte(seitenFehler("stoerung"))).toEqual({ message: SEITEN_MELDUNG.stoerung, retry: true });
    expect(fehlerKarte(seitenFehler("ausgelastet"))).toEqual({ message: SEITEN_MELDUNG.ausgelastet, retry: true });
    expect(fehlerKarte(seitenFehler("unlesbar"))).toEqual({ message: SEITEN_MELDUNG.unlesbar, retry: false });
    expect(fehlerKarte(seitenFehler("passwort"))).toEqual({ message: SEITEN_MELDUNG.passwort, retry: false });
    expect(fehlerKarte(seitenFehler("bild"))).toEqual({ message: "Das Bild lässt sich nicht darstellen.", retry: false });
  });

  it("nimmt einen fremden Fehler (Netz, Server) als Störung", () => {
    expect(fehlerKarte(new Error("Failed to fetch"))).toEqual({ message: SEITEN_MELDUNG.stoerung, retry: true });
    expect(fehlerKarte("kaputt")).toEqual({ message: SEITEN_MELDUNG.stoerung, retry: true });
  });
});

describe("Seiten und Fundstellen in Punkt", () => {
  it("gibt Seitenzahl und Größen weiter wie der Leser des Bausteins", () => {
    expect(alsInfo(51, [{ breite: 595, hoehe: 842 }])).toEqual({ pages: 51, sizes: [{ width: 595, height: 842 }] });
  });

  it("nimmt ein Bild als eine Seite in seiner Größe, ohne eigene Größe A4 hoch", () => {
    expect(bildInfo(40, 100)).toEqual({ pages: 1, sizes: [{ width: 40, height: 100 }] });
    expect(bildInfo(0, 0)).toEqual({ pages: 1, sizes: [{ width: 595, height: 842 }] });
  });

  it("rechnet eine Fundstelle aus Anteilen der Seite in Punkt um", () => {
    expect(fundMarke(2, { x: 0.1, y: 0.5, breite: 0.2, hoehe: 0.25 }, { breite: 600, hoehe: 800 })).toEqual({
      page: 2,
      boxes: [{ x: 60, y: 400, width: 120, height: 200 }],
    });
  });
});
