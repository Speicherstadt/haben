import { describe, expect, it } from "vitest";
import { verlassenNachfragen } from "./verlassen-nachfragen.ts";

describe("verlassenNachfragen", () => {
  it("fragt bei Änderungen und anderem Pfad", () => {
    expect(verlassenNachfragen({ geaendert: true, von: "/angebote/neu", nach: "/kontakte" })).toBe(true);
  });

  it("fragt nicht ohne Änderungen, auch nicht bei einem neuen Entwurf mit Vorgaben", () => {
    expect(verlassenNachfragen({ geaendert: false, von: "/rechnungen/neu", nach: "/kontakte" })).toBe(false);
  });

  it("fragt nicht, wenn nur Suchparameter derselben Seite wechseln", () => {
    expect(verlassenNachfragen({ geaendert: true, von: "/kontakte/abc", nach: "/kontakte/abc" })).toBe(false);
  });
});
