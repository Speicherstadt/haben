import { afterEach, describe, expect, it, vi } from "vitest";
import {
  aktuelleSeite,
  anzeigebreite,
  bildbreite,
  bildquellen,
  geklicktesWort,
  ladeVorschaudaten,
  liegtQuer,
  seitenStand,
  seitenverhaeltnis,
  weiterGedreht,
  ZOOMSTUFEN,
  zoomStufe,
  zoomText,
} from "./belegseiten.ts";

describe("Seitenbilder der Belegvorschau (#2155)", () => {
  it("nimmt die nächste angebotene Breite, höchstens die größte: Andere Breiten rechnet der Server nicht", () => {
    expect([1, 600, 601, 1000, 1700, 2400, 99_999].map(bildbreite)).toEqual([600, 600, 1000, 1000, 2400, 2400, 2400]);
  });

  it("bietet dem Browser jede Breite mit ihrer Angabe an", () => {
    expect(bildquellen("b1", 3)).toBe(
      "/api/belegseite/b1/3?breite=600 600w, /api/belegseite/b1/3?breite=1000 1000w, /api/belegseite/b1/3?breite=1600 1600w, /api/belegseite/b1/3?breite=2400 2400w",
    );
  });
});

describe("Zoom und Drehen der Belegvorschau (#2155)", () => {
  it("geht eine Stufe größer oder kleiner und bleibt an den Enden stehen", () => {
    expect(zoomStufe(1, 1)).toBe(1.25);
    expect(zoomStufe(1, -1)).toBe(0.75);
    expect(zoomStufe(ZOOMSTUFEN[0], -1)).toBe(ZOOMSTUFEN[0]);
    expect(zoomStufe(ZOOMSTUFEN.at(-1)!, 1)).toBe(ZOOMSTUFEN.at(-1));
  });

  it("findet von einem Wert zwischen den Stufen zur nächsten", () => {
    expect(zoomStufe(1.1, 1)).toBe(1.25);
    expect(zoomStufe(1.1, -1)).toBe(1);
  });

  it("schreibt den Zoom in Prozent", () => {
    expect([0.5, 1, 1.25].map(zoomText)).toEqual(["50 %", "100 %", "125 %"]);
  });

  it("dreht im Uhrzeigersinn um je ein Viertel und kommt nach vier Schritten wieder an", () => {
    expect([0, 90, 180, 270].map((d) => weiterGedreht(d as 0))).toEqual([90, 180, 270, 0]);
  });

  it("gibt der gedrehten Seite das umgekehrte Seitenverhältnis", () => {
    const a4 = { breite: 595, hoehe: 842 };
    expect([0, 90, 180, 270].map((d) => liegtQuer(d as 0))).toEqual([false, true, false, true]);
    expect(seitenverhaeltnis(a4, 0)).toBeCloseTo(595 / 842, 10);
    expect(seitenverhaeltnis(a4, 180)).toBeCloseTo(595 / 842, 10);
    expect(seitenverhaeltnis(a4, 90)).toBeCloseTo(842 / 595, 10);
  });

  it("zeigt das Bild einer quer liegenden Seite so breit, wie ihre Fläche hoch ist", () => {
    const a4 = { breite: 595, hoehe: 842 };
    expect([0, 90, 180, 270].map((d) => anzeigebreite(842, a4, d as 0))).toEqual([842, 595, 842, 595]);
    expect(anzeigebreite(0.2, a4, 0)).toBe(1);
  });

  it("bleibt bei einer Seite ohne Fläche bei der Breite der aufrechten: Keine Zahl vergliche React nie als gleich", () => {
    // Bei `/UserUnit 0` meldet der Leser 0 × 0, und 0 / 0 ist keine Zahl
    expect([0, 90, 180, 270].map((d) => anzeigebreite(600, { breite: 0, hoehe: 0 }, d as 0))).toEqual([600, 600, 600, 600]);
    expect(anzeigebreite(600, { breite: 595, hoehe: 0 }, 90)).toBe(600);
  });
});

describe("Klick auf ein Wort der Belegvorschau (#2155)", () => {
  const wort = { text: "119,00" };

  it("meint das Wort, wenn nichts markiert ist oder der Browser keine Auswahl kennt", () => {
    expect(geklicktesWort(wort, { isCollapsed: true })).toBe(wort);
    expect(geklicktesWort(wort, null)).toBe(wort);
  });

  it("meint kein Wort, wenn dabei Text markiert wurde: Wer markiert, wollte nicht klicken", () => {
    expect(geklicktesWort(wort, { isCollapsed: false })).toBeNull();
  });

  it("meint kein Wort neben den Wörtern", () => {
    expect(geklicktesWort(null, { isCollapsed: true })).toBeNull();
  });
});

describe("Aktuelle Seite der Belegvorschau (#2155)", () => {
  // Drei Seiten von je 800 px mit 16 px Abstand in einem Bereich von 600 px Höhe
  const oben = [16, 832, 1648];

  it("zählt die Seite, deren Oberkante zuletzt über die Mitte des Bereichs gerollt ist", () => {
    expect(aktuelleSeite(oben, 0, 600)).toBe(1);
    expect(aktuelleSeite(oben, 531, 600)).toBe(1);
    expect(aktuelleSeite(oben, 532, 600)).toBe(2);
    expect(aktuelleSeite(oben, 1848, 600)).toBe(3);
  });

  it("bleibt bei Seite 1, solange keine Seite gemessen ist oder die erste unter der Mitte beginnt", () => {
    expect(aktuelleSeite([], 0, 600)).toBe(1);
    expect(aktuelleSeite([400], 0, 600)).toBe(1);
  });

  it("nennt Seite und Seitenzahl", () => {
    expect(seitenStand(2, 12)).toBe("Seite 2 von 12");
  });
});

describe("Nachladen bei ausgelasteter Belegvorschau", () => {
  afterEach(() => vi.useRealTimers());

  it("verdoppelt die Wartezeit bis auf acht Sekunden und beendet die Wiederholungen nach Erfolg", async () => {
    vi.useFakeTimers();
    const laden = vi.fn(async (): Promise<{ seiten: number } | "ausgelastet"> => "ausgelastet");
    const fertig = vi.fn();
    ladeVorschaudaten(laden, fertig);
    for (const pause of [500, 1000, 2000, 4000, 8000, 8000]) {
      const aufrufe = laden.mock.calls.length;
      await vi.advanceTimersByTimeAsync(pause - 1);
      expect(laden).toHaveBeenCalledTimes(aufrufe);
      await vi.advanceTimersByTimeAsync(1);
      expect(laden).toHaveBeenCalledTimes(aufrufe + 1);
    }
    laden.mockResolvedValue({ seiten: 3 });
    await vi.advanceTimersByTimeAsync(8000);
    expect(fertig).toHaveBeenCalledExactlyOnceWith({ seiten: 3 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fragt nach dem Verlassen des Belegs auch bei ausstehendem Versuch nicht erneut an", async () => {
    vi.useFakeTimers();
    const laden = vi.fn(async () => "ausgelastet" as const);
    const fertig = vi.fn();
    const verlassen = ladeVorschaudaten(laden, fertig);
    await vi.advanceTimersByTimeAsync(100);
    verlassen();
    await vi.advanceTimersByTimeAsync(8000);
    expect(laden).toHaveBeenCalledTimes(1);
    expect(fertig).not.toHaveBeenCalled();
  });
});
