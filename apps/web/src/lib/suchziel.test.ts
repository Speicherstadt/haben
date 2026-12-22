import { describe, expect, it } from "vitest";
import { offenerEntwurf, suchziel } from "./suchziel.ts";

describe("Suchfeld (#1253)", () => {
  it("hält Getipptes, bis es in der Adresse steht", () => {
    expect(offenerEntwurf("miet", "")).toBe("miet");
    expect(offenerEntwurf("miete", "miet")).toBe("miete");
    expect(offenerEntwurf("", "miete")).toBe("");
  });

  it("hält nichts mehr, sobald die Suche übernommen ist, sonst setzte das Feld eine von „Nächsten offenen“ geleerte Suche wieder ein", () => {
    const entwurf = offenerEntwurf("miete", "miete");
    expect(entwurf).toBeNull();
    expect(offenerEntwurf(entwurf, "")).toBeNull();
  });

  // Während der Loader läuft, steht die Suche der Navigation schon in `location`; `initial` und `resolvedLocation` sind noch die alten
  const ort = (suche?: string, pathname = "/bank") => ({ pathname, search: { suche } });
  const laeuft = (alt: string | undefined, neu: string | undefined) => suchziel({ location: ort(neu), resolvedLocation: ort(alt) }, alt ?? "");

  it("schickt Gelöschtes und Zurückgetipptes ab, während die vorige Suche noch lädt", () => {
    expect(offenerEntwurf("m", laeuft("", "m"))).toBeNull();
    expect(offenerEntwurf("", laeuft("", "m"))).toBe("");
    expect(offenerEntwurf("miete", laeuft("miete", "mietee"))).toBe("miete");
    expect(offenerEntwurf("miete", laeuft("miete", undefined))).toBe("miete");
    expect(offenerEntwurf("mietee", laeuft("", "miete"))).toBe("mietee");
  });

  it("folgt „Nächsten offenen“ und Browser-Zurück schon während des Ladens", () => {
    expect(laeuft("miete", undefined)).toBe("");
    expect(laeuft(undefined, "miete")).toBe("miete");
  });

  it("nennt auch die Tags, zu denen die Navigation geht, und nach Zurück wieder die vorigen (#2377)", () => {
    const mitTags = (tags?: string) => ({ pathname: "/kontakte", search: { tags } });
    expect(suchziel({ location: mitTags("a,b"), resolvedLocation: mitTags("a") }, "a", "tags")).toBe("a,b");
    expect(suchziel({ location: mitTags(), resolvedLocation: mitTags() }, "", "tags")).toBe("");
  });

  it("behält die Suche beim Wechsel auf eine andere Seite und vor dem ersten Laden", () => {
    expect(suchziel({ location: ort(undefined, "/belege"), resolvedLocation: ort("miete") }, "miete")).toBe("miete");
    expect(suchziel({ location: ort("miete"), resolvedLocation: undefined }, "miete")).toBe("miete");
  });

  it("liest eine von Hand geschriebene Zahl wie `?suche=2026` als Text, wie die Seite sie sucht", () => {
    expect(suchziel({ location: { pathname: "/bank", search: { suche: 2026 } }, resolvedLocation: ort("") }, "")).toBe("2026");
  });

  it("schickt eine Suche aus der Adresse ohne Tippen nicht ab", () => {
    expect(offenerEntwurf(null, "miete")).toBeNull();
  });
});
