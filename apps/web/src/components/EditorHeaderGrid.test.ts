import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { headerGridStep } from "./EditorHeaderGrid.tsx";

describe("Kopfraster der Editoren (#355, #2991, #3008)", () => {
  it("stellt Kunde und Datum ab 520 px Breite nebeneinander, darunter untereinander", () => {
    expect(headerGridStep(375)).toBe("schmal");
    expect(headerGridStep(519)).toBe("schmal");
    expect(headerGridStep(520)).toBe("breit");
    expect(headerGridStep(1200)).toBe("breit");
  });

  it("steht nur über EditorHeaderGrid im Code: ohne dessen Messung richteten sich die Felder dauerhaft nach dem Fenster", () => {
    const src = resolve(import.meta.dirname, "..");
    const roh = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((datei) => datei.endsWith(".tsx") && !datei.endsWith("EditorHeaderGrid.tsx"))
      .filter((datei) =>
        /<(?!EditorHeaderGrid\b)[A-Za-z][^>]*\bclassName=[^>]*\b(?:editor-kopf-grid|belegdaten-grid)\b/.test(readFileSync(join(src, datei), "utf8")),
      );
    expect(roh).toEqual([]);
  });
});
