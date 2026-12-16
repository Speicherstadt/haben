import { existsSync, readFileSync } from "node:fs";
import { LETTERHEAD_FONTS, type LetterheadFont } from "@haben/core";
import { describe, expect, it } from "vitest";
import { fontFamilyOf, fontGroups, fontOfItem, isLetterheadFontChoice, LETTERHEAD_FONT_FILES, subsetFileName } from "./letterhead-font.ts";

const FONTS = Object.keys(LETTERHEAD_FONTS) as LetterheadFont[];

describe("Auswahl der Belegschrift", () => {
  it("stellt „Wie im Layout“ allein oben, darunter jede Schrift genau einmal, ohne und mit Serifen", () => {
    const [layout, sans, serif] = fontGroups(undefined);
    expect(layout).toEqual({ title: "", options: [{ value: "layout", label: "Wie im Layout", description: "Jedes Layout bringt seine Schrift mit" }] });
    expect(sans!.title).toBe("Ohne Serifen");
    expect(serif!.options.map((option) => option.label)).toEqual(["IBM Plex Serif", "Literata", "Lora"]);
    expect([...sans!.options, ...serif!.options].map((option) => option.value).sort()).toEqual([...FONTS].sort());
  });

  it("nennt bei „Wie im Layout“ die Schrift des Layouts, wo eines feststeht", () => {
    expect(fontGroups("inter")[0]!.options).toEqual([{ value: "layout", label: "Wie im Layout (Inter)" }]);
  });

  it("zeigt jeden Eintrag in seiner Schrift, „Wie im Layout“ in keiner", () => {
    expect(fontOfItem("lora")).toBe("lora");
    expect(fontOfItem("layout")).toBeUndefined();
    expect(fontOfItem("comic-sans")).toBeUndefined();
  });

  it("lässt nur bekannte Werte als Schrift durch", () => {
    expect(isLetterheadFontChoice("layout")).toBe(true);
    expect(isLetterheadFontChoice("lora")).toBe(true);
    expect(isLetterheadFontChoice("comic-sans")).toBe(false);
  });

  it("fällt auf die passende Gattung zurück, solange die Datei lädt", () => {
    expect(fontFamilyOf("lora")).toBe('"Belegschrift I", serif');
    expect(fontFamilyOf("inter")).toBe('"Belegschrift F", sans-serif');
  });
});

describe("Schriftdateien der Belege im Browser", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

  it.each(FONTS)("%s hat Normal und SemiBold, beide aus ihrer Teilmenge", (font) => {
    const { family } = LETTERHEAD_FONT_FILES[font];
    for (const [cssWeight, weight, source] of [
      ["400", "Regular", LETTERHEAD_FONT_FILES[font].regular],
      ["600", "SemiBold", LETTERHEAD_FONT_FILES[font].semibold],
    ] as const) {
      const rule = new RegExp(`@font-face \\{ font-family: "${family}"; font-style: normal; font-weight: ${cssWeight};[^}]*url\\("([^"]+)"\\)`).exec(css);
      expect(rule, `${font} ${cssWeight}`).not.toBeNull();
      expect(rule![1]).toBe(`./fonts/letterhead/${subsetFileName(font, weight)}.woff2`);
      expect(existsSync(new URL(rule![1]!, new URL("../styles.css", import.meta.url)))).toBe(true);
      // Die Teilmenge stammt aus einer Datei, die Typst auch einbettet
      expect(existsSync(new URL(`../../../../packages/dokumente/fonts/${source}.ttf`, import.meta.url))).toBe(true);
    }
  });

  it("nennt in Familie und Dateiname keinen reservierten Namen einer Schrift (SIL OFL, Lora und Source)", () => {
    for (const font of FONTS) {
      for (const name of [LETTERHEAD_FONT_FILES[font].family, subsetFileName(font, "Regular"), subsetFileName(font, "SemiBold")]) {
        expect(name).not.toMatch(/lora|source/i);
      }
    }
  });
});
