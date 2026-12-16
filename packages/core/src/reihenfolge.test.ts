import { describe, expect, it } from "vitest";
import { listBlocks, moveBlock } from "./reihenfolge.ts";

const nie = () => false;

describe("Reihenfolge einer Liste in Blöcken", () => {
  it("ohne Regel ist jedes Element ein eigener Block", () => {
    expect(listBlocks(3, nie)).toEqual([
      { start: 0, length: 1 },
      { start: 1, length: 1 },
      { start: 2, length: 1 },
    ]);
  });

  it("ein Element, das am Block davor hängt, verlängert ihn", () => {
    // 0 | 1 2 3 | 4
    expect(listBlocks(5, (i) => i === 2 || i === 3)).toEqual([
      { start: 0, length: 1 },
      { start: 1, length: 3 },
      { start: 4, length: 1 },
    ]);
  });

  it("das erste Element beginnt immer einen Block", () => {
    expect(listBlocks(2, () => true)).toEqual([{ start: 0, length: 2 }]);
  });

  it("verschiebt einen Block nach oben und nach unten", () => {
    const items = ["a", "b", "c"];
    const blocks = listBlocks(3, nie);
    expect(moveBlock(items, blocks, 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveBlock(items, blocks, 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveBlock(items, blocks, 0, 2)).toEqual(["b", "c", "a"]);
  });

  it("ein Block wandert ganz, nie landet etwas in seiner Mitte", () => {
    // A [B B' B''] C
    const items = ["A", "B", "B'", "B''", "C"];
    const blocks = listBlocks(5, (i) => i === 2 || i === 3);
    expect(moveBlock(items, blocks, 1, 0)).toEqual(["B", "B'", "B''", "A", "C"]);
    expect(moveBlock(items, blocks, 1, 2)).toEqual(["A", "C", "B", "B'", "B''"]);
    expect(moveBlock(items, blocks, 2, 1)).toEqual(["A", "C", "B", "B'", "B''"]);
    expect(moveBlock(items, blocks, 0, 1)).toEqual(["B", "B'", "B''", "A", "C"]);
  });

  it("dieselbe Stelle oder eine außerhalb lässt die Liste unverändert", () => {
    const items = ["a", "b"];
    const blocks = listBlocks(2, nie);
    expect(moveBlock(items, blocks, 1, 1)).toBe(items);
    expect(moveBlock(items, blocks, 0, -1)).toBe(items);
    expect(moveBlock(items, blocks, 0, 2)).toBe(items);
  });
});
