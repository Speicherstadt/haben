import { describe, expect, it } from "vitest";
import { sheetInset } from "./sheet-inset.ts";

describe("sheetInset: das Blatt über der Bildschirmtastatur", () => {
  it("steht ohne Tastatur unten bündig", () => {
    expect(sheetInset({ windowHeight: 812, visibleHeight: 812, visibleTop: 0 })).toEqual({ bottom: 0, height: 812 });
  });

  it("endet über der Tastatur, die das Layout überdeckt", () => {
    expect(sheetInset({ windowHeight: 812, visibleHeight: 512, visibleTop: 0 })).toEqual({ bottom: 300, height: 512 });
  });

  it("rechnet den Versatz ein, wenn der Browser die Ansicht nach oben geschoben hat", () => {
    expect(sheetInset({ windowHeight: 812, visibleHeight: 512, visibleTop: 120 })).toEqual({ bottom: 180, height: 512 });
  });

  it("wird nie negativ und rundet auf ganze Pixel", () => {
    expect(sheetInset({ windowHeight: 812, visibleHeight: 812.4, visibleTop: 0.3 })).toEqual({ bottom: 0, height: 812 });
  });
});
