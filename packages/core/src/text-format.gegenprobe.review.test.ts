import { describe, expect, it } from "vitest";
import { plainFormattedText } from "./text-format.ts";
import { toggleTextStyle } from "./text-format-edit.ts";

describe("Gegenproben zu #2102 (TDD-Review)", () => {
  it("liest einen Bereich hinter Klammer oder Anführungszeichen auch dann, wenn das Wort sonst wie ein Pfad aussähe", () => {
    expect(plainFormattedText("(`C:\\x\\`)")).toBe("(C:\\x\\)");
    expect(plainFormattedText("„`a`/b“")).toBe("„a/b“");
  });

  it("wählt nach dem Knopf den ganzen Bereich samt Backticks aus", () => {
    expect(toggleTextStyle("Ein `*x*` hier", 5, 5, "bold")).toEqual({ text: "Ein *`*x*`* hier", start: 5, end: 10 });
    expect(toggleTextStyle("*Ein `*x*` hier*", 7, 7, "bold")).toEqual({ text: "*Ein* `*x*` *hier*", start: 6, end: 11 });
  });
});
