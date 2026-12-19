import { describe, expect, it } from "vitest";
import { alsJson, vitestAusLog, zusammen } from "./laufzeiten.ts";

describe("Laufzeiten aus den Logs der CI (scripts/ci/laufzeiten.ts)", () => {
  // Zeilen, wie GitHub sie im Log eines Jobs zeigt: Uhrzeit davor, Farben von Vitest als Steuerzeichen
  it("liest je Vitest-Datei die Dauer, eine doppelt gelaufene mit der längeren", () => {
    const log = [
      "2026-12-18T22:02:55.2993739Z  \x1b[32m✓\x1b[39m apps/web/src/a.test.ts \x1b[2m(\x1b[22m\x1b[2m38 tests\x1b[22m\x1b[2m)\x1b[22m\x1b[33m 5937\x1b[2mms\x1b[22m\x1b[39m",
      "2026-12-18T22:02:56.0000000Z  ✓ packages/b.test.ts (1 test | 1 skipped) 12ms",
      "2026-12-18T22:02:57.0000000Z  ✓ apps/web/src/a.test.ts (38 tests) 7000ms",
      "2026-12-18T22:02:58.0000000Z  ↓ packages/c.test.ts (2 tests | 2 skipped)",
      "2026-12-18T22:02:59.0000000Z stdout | apps/web/src/a.test.ts > Fall",
    ].join("\n");
    expect(Object.fromEntries(vitestAusLog(log))).toEqual({ "apps/web/src/a.test.ts": 7000, "packages/b.test.ts": 12, "packages/c.test.ts": 0 });
  });

  it("nimmt aus mehreren Jobs den höchsten Wert, nach Namen sortiert", () => {
    const ergebnis = zusammen(
      [
        new Map([
          ["b", 2],
          ["a", 5],
        ]),
        new Map([["b", 3]]),
      ],
      (neu, bisher) => neu > bisher,
    );
    expect(Object.entries(ergebnis)).toEqual([
      ["a", 5],
      ["b", 3],
    ]);
  });

  it("schreibt einen Eintrag je Zeile, gültiges JSON", () => {
    const text = alsJson({ quelle: "Lauf 1", dateien: { "a.test.ts": 1500, "b.test.ts": 20 } });
    expect(text).toBe(["{", '  "quelle": "Lauf 1",', '  "dateien": {', '    "a.test.ts": 1500,', '    "b.test.ts": 20', "  }", "}", ""].join("\n"));
    expect(JSON.parse(text).dateien["a.test.ts"]).toBe(1500);
  });
});
