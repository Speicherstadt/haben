import { describe, expect, it } from "vitest";
import { isChosen, toggleEntry } from "./multi-combobox.ts";

const nord = { key: "1", label: "Nord" };
const sued = { key: "2", label: "Süd" };

describe("Wahl mehrerer Einträge", () => {
  it("schaltet an und aus, neu gewählte stehen hinten", () => {
    expect(toggleEntry([nord], sued)).toEqual([nord, sued]);
    expect(toggleEntry([nord, sued], nord)).toEqual([sued]);
  });

  it("vergleicht den Schlüssel, nicht die Bezeichnung", () => {
    expect(isChosen([nord], { key: "1", label: "Norden" })).toBe(true);
    expect(toggleEntry([nord], { key: "3", label: "Nord" })).toHaveLength(2);
  });
});
