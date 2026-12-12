import { describe, expect, it } from "vitest";
import { literalSpans, parseTextFormatting } from "./text-format.ts";

const dauer = (f: () => unknown) => {
  const start = performance.now();
  f();
  return performance.now() - start;
};
const fill = (unit: string, length: number) => unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
const LANG = 100_000;

// Wer jedes Wort einmal liest, braucht für jeden Fall unter 40 ms; die Grenze lässt mehr als Faktor 10 Luft. Wer ein Wort an
// jeder Stelle bis zu seinem Ende liest, braucht bei diesen Längen mehr als das Doppelte der Grenze.
describe("Laufzeit bei langen Wörtern", () => {
  it.each([
    ["Satzzeichen in einem Pfad", `/${".".repeat(LANG - 2)}x`, {}],
    ["kurze Auszeichnungen in einem Wort", fill("*a*", LANG), {}],
    ["Pfade, die vor `\\\\*` enden, in einem Wort", fill("b/a\\\\*.*", 3 * LANG), {}],
    ["Backslashes ab Laufwerkswurzel, die Escapes sind", fill("*\\_*.", 3 * LANG), {}],
    ["Escapes über den Trenner hinweg", fill("\\_a\\b|", 3 * LANG), { separator: "|" }],
  ])(
    "%s",
    (_, text, options) => {
      expect(dauer(() => parseTextFormatting(text, options))).toBeLessThan(500);
    },
    30_000,
  );

  it("Fußzeile mit Trenner", () => {
    const text = fill("|\\_", 2 * LANG);
    expect(dauer(() => literalSpans(text, { separator: "|" }))).toBeLessThan(500);
  }, 30_000);
});
