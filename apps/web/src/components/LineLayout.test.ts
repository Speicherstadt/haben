import { describe, expect, it, vi } from "vitest";
import { duplizierenAktionen, lineLayoutActions } from "./LineLayout.tsx";

describe("lineLayoutActions", () => {
  const ohne = { key: 1, heading: null, textAfter: null, subtotalAfter: false, hidePrice: false };
  it("bietet über einer Position eine Überschrift an", () => {
    expect(lineLayoutActions(ohne, () => {}).map((a) => a.key)).toContain("ueberschrift");
  });

  it("bietet über einer Alternative keine an: Die Überschrift trennte sie beim Sortieren von ihrer Hauptposition (#355)", () => {
    expect(lineLayoutActions(ohne, () => {}, undefined, { ueberschrift: false }).map((a) => a.key)).not.toContain("ueberschrift");
  });

  it("bietet eine Textzeile an, solange unter der Position keine steht (#1210)", () => {
    const aenderungen: object[] = [];
    vi.stubGlobal("requestAnimationFrame", () => 0);
    lineLayoutActions(ohne, (patch) => aenderungen.push(patch))
      .find((a) => a.key === "textzeile")
      ?.onSelect?.();
    vi.unstubAllGlobals();
    expect(aenderungen).toEqual([{ textAfter: "" }]);
    expect(lineLayoutActions({ ...ohne, textAfter: "" }, () => {}).map((a) => a.key)).not.toContain("textzeile");
  });
});

it("bietet Duplizieren im Menü nur unter der Positionsgrenze an", () => {
  const dupliziere = () => {};
  expect(duplizierenAktionen(199, dupliziere)).toEqual([{ key: "duplizieren", label: "Duplizieren", onSelect: dupliziere }]);
  expect(duplizierenAktionen(200, dupliziere)).toEqual([]);
  expect(duplizierenAktionen(200, dupliziere, 500)).toEqual([{ key: "duplizieren", label: "Duplizieren", onSelect: dupliziere }]);
  expect(duplizierenAktionen(500, dupliziere, 500)).toEqual([]);
});
