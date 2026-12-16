import { afterEach, describe, expect, it, vi } from "vitest";
import { themeLabel, HOVER_DELAY_MS, type Preview, previewControl, columnKey, jumpInColumns } from "./theme-picker.ts";

const NO_MOD = { alt: false, ctrl: false, meta: false };
const COLORS = ["Wald", "Ozean", "Pflaume", "Graphit"];
const MODES_SHOWN = ["System", "Hell", "Dunkel"];

describe("themeLabel", () => {
  it("nennt Farbe und Modus im Knopf", () => {
    expect(themeLabel("wald", "system")).toBe("Wald · System");
    expect(themeLabel("pflaume", "dunkel")).toBe("Pflaume · Dunkel");
  });
});

describe("columnKey", () => {
  it("wechselt offen mit Pfeil links und rechts die Spalte und bleibt am Rand stehen", () => {
    expect(columnKey("ArrowRight", NO_MOD, true)).toBe(1);
    expect(columnKey("ArrowLeft", NO_MOD, true)).toBe(0);
  });

  it("lässt die Tasten bei geschlossener Liste, mit Umschalttasten und für hoch und runter durch", () => {
    expect(columnKey("ArrowRight", NO_MOD, false)).toBeNull();
    expect(columnKey("ArrowLeft", { ...NO_MOD, alt: true }, true)).toBeNull();
    expect(columnKey("ArrowDown", NO_MOD, true)).toBeNull();
    expect(columnKey("Enter", NO_MOD, true)).toBeNull();
  });
});

describe("jumpInColumns", () => {
  it("springt per Buchstabe in die Spalte, in der der Eintrag steht", () => {
    expect(jumpInColumns([COLORS, MODES_SHOWN], { column: 0, row: 0 }, "o")).toEqual({ column: 0, row: 1 });
    expect(jumpInColumns([COLORS, MODES_SHOWN], { column: 0, row: 0 }, "d")).toEqual({ column: 1, row: 2 });
    expect(jumpInColumns([COLORS, MODES_SHOWN], { column: 1, row: 2 }, "w")).toEqual({ column: 0, row: 0 });
  });

  it("sucht ab der aktiven Zeile weiter und beginnt ohne aktive oben", () => {
    expect(jumpInColumns([COLORS, MODES_SHOWN], null, "g")).toEqual({ column: 0, row: 3 });
    expect(jumpInColumns([["Hamburg", "Hell"], ["Halle"]], { column: 0, row: 1 }, "h")).toEqual({ column: 1, row: 0 });
  });

  it("meldet null, wenn kein Eintrag passt", () => {
    expect(jumpInColumns([COLORS, MODES_SHOWN], { column: 0, row: 0 }, "x")).toBeNull();
  });
});

describe("previewControl", () => {
  function setup() {
    vi.useFakeTimers();
    const shown: (Preview | null)[] = [];
    const control = previewControl((preview) => shown.push(preview), globalThis);
    return { shown, control };
  }
  afterEach(() => vi.useRealTimers());

  it("zeigt die Maus erst nach dem Verweilen, Pfeiltasten und das Ende sofort", () => {
    const { shown, control } = setup();
    control.preview({ theme: "ozean" }, true);
    expect(shown).toEqual([]);
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    expect(shown).toEqual([{ theme: "ozean", mode: null }]);
    control.preview({ mode: "dunkel" }, false);
    control.preview({ theme: null, mode: null }, true);
    expect(shown.slice(1)).toEqual([{ theme: "ozean", mode: "dunkel" }, null]);
  });

  it("beendet beim Abbau eine sichtbare Probe und verwirft eine wartende", () => {
    const { shown, control } = setup();
    control.preview({ mode: "hell" }, false);
    control.preview({ theme: "graphit" }, true);
    control.stop();
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    expect(shown).toEqual([{ theme: null, mode: "hell" }, null]);
  });
});
