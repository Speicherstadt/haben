import { afterEach, describe, expect, it, vi } from "vitest";
import { anzeigeStand, NICHT_ANGEMELDET, neuPruefenErlaubt, nichtAngemeldet } from "./anmeldestatus.ts";

const STAND = { user: { name: "Max", role: "inhaber" } };

describe("anzeigeStand", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gibt im Browser den Stand der angezeigten Seite zurück, solange der Pfad bleibt", () => {
    vi.stubGlobal("document", {});
    const speicher = anzeigeStand<typeof STAND>();
    expect(speicher.fuer("/buchungen", false)).toBeUndefined();
    speicher.merken("/buchungen", STAND);
    expect(speicher.fuer("/buchungen", false)).toBe(STAND);
  });

  it("fragt bei einem anderen Pfad neu, auch bei einem anderen Eintrag derselben Seite", () => {
    vi.stubGlobal("document", {});
    const speicher = anzeigeStand<typeof STAND>();
    speicher.merken("/rechnungen/a", STAND);
    expect(speicher.fuer("/rechnungen", false)).toBeUndefined();
    expect(speicher.fuer("/rechnungen/b", false)).toBeUndefined();
  });

  it("fragt neu, wenn router.invalidate das Layout für ungültig erklärt hat", () => {
    vi.stubGlobal("document", {});
    const speicher = anzeigeStand<typeof STAND>();
    speicher.merken("/einstellungen", STAND);
    expect(speicher.fuer("/einstellungen", true)).toBeUndefined();
  });

  it("vergisst den Stand beim Abmelden und wenn das Layout verschwindet", () => {
    vi.stubGlobal("document", {});
    const speicher = anzeigeStand<typeof STAND>();
    speicher.merken("/buchungen", STAND);
    speicher.vergessen();
    expect(speicher.fuer("/buchungen", false)).toBeUndefined();
  });

  it("liefert am Server nie einen Stand, auch wenn einer gemerkt wäre", () => {
    vi.stubGlobal("document", undefined);
    const speicher = anzeigeStand<typeof STAND>();
    speicher.merken("/buchungen", STAND);
    expect(speicher.fuer("/buchungen", false)).toBeUndefined();
  });
});

describe("nichtAngemeldet", () => {
  it("erkennt die Ablehnung der Server Functions ohne Sitzung, sonst nichts", () => {
    expect(nichtAngemeldet(new Error(NICHT_ANGEMELDET))).toBe(true);
    expect(nichtAngemeldet(new Error("Das darf nur der Inhaber. Die Steuerberatung hat nur Lesezugriff."))).toBe(false);
    expect(nichtAngemeldet(NICHT_ANGEMELDET)).toBe(false);
    expect(nichtAngemeldet(undefined)).toBe(false);
  });
});

describe("neuPruefenErlaubt", () => {
  it("lässt höchstens eine neue Prüfung in zehn Sekunden zu", () => {
    const speicher = { zuletzt: 0 };
    expect(neuPruefenErlaubt(speicher, 100_000)).toBe(true);
    expect(neuPruefenErlaubt(speicher, 109_999)).toBe(false);
    expect(neuPruefenErlaubt(speicher, 110_000)).toBe(true);
  });
});
