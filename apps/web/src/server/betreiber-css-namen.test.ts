import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NACHFOLGER, veralteteVariablen } from "./betreiber-css-namen.ts";

describe("Alte Variablen in betreiber.css (#4540)", () => {
  it("nennt jeden alten Namen einmal mit dem neuen, gesetzt oder gelesen", () => {
    expect(veralteteVariablen(":root { --ground: #fff; --accent: red }\n.x { color: var( --muted ); background: var(--ground, white) }")).toEqual([
      "betreiber.css: --ground wirkt nicht mehr und heißt jetzt --background-color.",
      "betreiber.css: --muted wirkt nicht mehr und heißt jetzt --text-subtle.",
    ]);
  });

  it("sagt dazu, was sich über den Namen hinaus ändert", () => {
    expect(veralteteVariablen(":root { --card-border: 1px solid red; --focus: red; --ink-2: red }")).toEqual([
      "betreiber.css: --card-border wirkt nicht mehr und heißt jetzt --card-border-color, nur noch mit der Farbe, ohne Breite und Linienart (ohne Rand: transparent).",
      "betreiber.css: --focus wirkt nicht mehr und heißt jetzt --focus-ring-color, für den aktiven Reiter --tab-indicator-color.",
      "betreiber.css: --ink-2 wirkt nicht mehr und entfällt, für Schrift gelten --text und --text-subtle.",
    ]);
  });

  it("meldet weder neue Namen noch Namen, die nur so anfangen, noch Kommentare", () => {
    const neu = ":root { --nav-width: 1px; --line-height: 1; --background-color: red; --nav-background-color: red; --mein--ink: red } .a--hover { color: red }";
    expect(veralteteVariablen(`/* früher --ink: red */ ${neu}`)).toEqual([]);
  });

  it("verweist nur auf Namen, die styles.css setzt, und keiner davon gilt selbst als alt", () => {
    const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
    const gesetzt = new Set(Array.from(css.matchAll(/(--[\w-]+)\s*:/g), (m) => m[1]!));
    const ziele = Object.values(NACHFOLGER).flatMap((text) => text.match(/--[\w-]+/g) ?? []);
    expect(ziele.filter((name) => !gesetzt.has(name))).toEqual([]);
    expect(ziele.filter((name) => name in NACHFOLGER)).toEqual([]);
    expect(Object.keys(NACHFOLGER).filter((name) => gesetzt.has(name))).toEqual([]);
  });
});
