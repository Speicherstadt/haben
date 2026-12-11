import { describe, expect, it } from "vitest";
import { entbehrlicheAltstellen, letDeklarationen, neueLet } from "./regel.ts";

describe("letDeklarationen", () => {
  it("findet let in jeder Form, mit Zeile und den Namen ohne Typangabe", () => {
    const code = [
      "let x: number = 1, y;",
      "for (let i = 0; i < 3; i++) {}",
      "for (let k of liste) {}",
      "let [a, b] = paar;",
      "let { c, d: e }: T = objekt;",
      "export let f;",
      "function g() {",
      "  let h = 2;",
      "}",
    ].join("\n");
    expect(letDeklarationen("a.ts", code)).toEqual([
      { line: 1, declaration: "let x, y" },
      { line: 2, declaration: "let i" },
      { line: 3, declaration: "let k" },
      { line: 4, declaration: "let [a, b]" },
      { line: 5, declaration: "let { c, d: e }" },
      { line: 6, declaration: "let f" },
      { line: 8, declaration: "let h" },
    ]);
  });

  it("übergeht const, var und let in Zeichenketten, Vorlagen, Kommentaren und als Name", () => {
    const code = [
      "// let a = 1",
      "/* let b */",
      'const s = "let c = 1";',
      "const t = `#let d = 1`;",
      "var e = 1;",
      "const let_ = { let: 1 };",
      "const f = let_.let;",
    ].join("\n");
    expect(letDeklarationen("a.ts", code)).toEqual([]);
  });

  it("liest TSX und JavaScript und zählt Zeilen nach Umlauten und Emoji richtig", () => {
    expect(letDeklarationen("a.tsx", 'const ä = "😀";\nconst A = () => <div>let</div>;\nlet b = <A />;')).toEqual([{ line: 3, declaration: "let b" }]);
    expect(letDeklarationen("a.mjs", "export default function () {\n  let z = 1;\n}")).toEqual([{ line: 2, declaration: "let z" }]);
  });
});

describe("neueLet", () => {
  const found = {
    "a.ts": [
      { line: 1, declaration: "let i" },
      { line: 5, declaration: "let i" },
      { line: 9, declaration: "let summe" },
    ],
  };

  it("lässt erfasste Stellen durch, auch verschoben und seltener", () => {
    expect(neueLet(found, { "a.ts": { "let i": 2, "let summe": 1 } })).toEqual([]);
    expect(neueLet({ "a.ts": [{ line: 30, declaration: "let i" }] }, { "a.ts": { "let i": 2, "let summe": 1 } })).toEqual([]);
  });

  it("meldet ein neues let und eins, das öfter vorkommt als erlaubt, mit Datei, Zeile und Weg", () => {
    const reports = neueLet(found, { "a.ts": { "let i": 1 } });
    expect(reports.map((r) => r.file)).toEqual(["a.ts:1", "a.ts:5", "a.ts:9"]);
    expect(reports[2]?.message).toContain("`let summe`");
    expect(reports[2]?.message).toContain("map/filter/reduce/Array.from");
  });

  it("meldet let in einer Datei, die nicht in der Liste steht", () => {
    expect(neueLet({ "neu.ts": [{ line: 2, declaration: "let x" }] }, {}).map((r) => r.file)).toEqual(["neu.ts:2"]);
  });
});

describe("entbehrlicheAltstellen", () => {
  it("nennt Einträge, die seltener oder nicht mehr vorkommen, mit --aufraeumen", () => {
    const reports = entbehrlicheAltstellen({ "a.ts": [{ line: 1, declaration: "let i" }] }, { "a.ts": { "let i": 2 }, "weg.ts": { "let x": 1 } });
    expect(reports.map((r) => r.file)).toEqual(["a.ts", "weg.ts"]);
    expect(reports[0]?.message).toContain("scripts/kein-let/pruefen.ts --aufraeumen");
  });
});
