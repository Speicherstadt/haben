import { afterEach, describe, expect, it, vi } from "vitest";
import { bildbreite, geduldig, geklicktesWort, ladeVorschaudaten } from "./belegseiten.ts";

describe("Seitenbilder der Belegvorschau (#2155)", () => {
  it("nimmt die nächste angebotene Breite, höchstens die größte: Andere Breiten rechnet der Server nicht", () => {
    expect([1, 600, 601, 1000, 1700, 2400, 99_999].map(bildbreite)).toEqual([600, 600, 1000, 1000, 2400, 2400, 2400]);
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

describe("Geduldig nachfragen (Text und Suche der Seitenansicht)", () => {
  afterEach(() => vi.useRealTimers());

  it("fragt nach „ausgelastet“ wieder und gibt die erste richtige Antwort zurück", async () => {
    vi.useFakeTimers();
    const laden = vi.fn<() => Promise<string | "ausgelastet">>().mockResolvedValueOnce("ausgelastet").mockResolvedValueOnce("Treffer");
    const antwort = geduldig(laden, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(500);
    await expect(antwort).resolves.toBe("Treffer");
    expect(laden).toHaveBeenCalledTimes(2);
  });

  it("lehnt mit dem Grund ab, wenn der Beleg die Ansicht verlässt, und fragt danach nicht mehr", async () => {
    vi.useFakeTimers();
    const laden = vi.fn(async () => "ausgelastet" as const);
    const abbruch = new AbortController();
    const antwort = geduldig(laden, abbruch.signal);
    await vi.advanceTimersByTimeAsync(100);
    abbruch.abort(new Error("verlassen"));
    await expect(antwort).rejects.toThrow("verlassen");
    await vi.advanceTimersByTimeAsync(8000);
    expect(laden).toHaveBeenCalledTimes(1);
  });

  it("gibt einen Fehler des Servers weiter", async () => {
    await expect(geduldig(() => Promise.reject(new Error("500")), new AbortController().signal)).rejects.toThrow("500");
  });
});
