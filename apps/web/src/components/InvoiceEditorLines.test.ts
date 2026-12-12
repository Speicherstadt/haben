import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { positionenBreite } from "./InvoiceEditorLines.tsx";

describe("Positionskarte im Belegeditor (#2611)", () => {
  it("ordnet die Breitenstufen an den Grenzen 520, 720 und 908 px exakt zu", () => {
    expect(positionenBreite(375)).toBe("handy");
    expect(positionenBreite(520)).toBe("handy");
    expect(positionenBreite(521)).toBe("schmal");
    // Mittel braucht die Zahlenreihe plus Innenabstand, Einzug einer Alternative, Rahmen einer Gruppe und größere Knöpfe
    // bei Touch: darunter ragten die Knöpfe heraus. Griff und Nummer stehen in der Linie über der Position (#355)
    expect(positionenBreite(720)).toBe("schmal");
    expect(positionenBreite(721)).toBe("mittel");
    expect(positionenBreite(907)).toBe("mittel");
    // Ab 908 px steht die Position in einer Reihe, die Bezeichnung so noch 172 px breit; mit der Spalte für § 35a EStG erst ab 1148 px
    expect(positionenBreite(908)).toBe("breit");
    expect(positionenBreite(1147, 1148)).toBe("mittel");
    expect(positionenBreite(1148, 1148)).toBe("breit");
    expect(positionenBreite(1400)).toBe("breit");
  });

  it("nutzt keinen CSS-Size-Container auf der Positionskarte (Chromium-159-Regression #2611)", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../styles.css"), "utf8");
    expect(css).not.toMatch(/positionen-beleg\s*\/\s*inline-size/);
    expect(css).not.toMatch(/@container\s+positionen-beleg\b/);
  });
});
