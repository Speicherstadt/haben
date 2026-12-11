import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { positionenBreite } from "./InvoiceEditorLines.tsx";

describe("Positionskarte im Belegeditor (#2611)", () => {
  it("ordnet die Breitenstufen an den Grenzen 520, 840 und 1180 px exakt zu", () => {
    expect(positionenBreite(375)).toBe("handy");
    expect(positionenBreite(520)).toBe("handy");
    expect(positionenBreite(521)).toBe("schmal");
    // Mittel braucht die Zahlenreihe (670 px) plus Vorspalte (98 px), Innenabstand (24 px), Rahmen einer Gruppe (26 px) und
    // größere Knöpfe bei Touch (12 px): darunter ragten die Knöpfe heraus
    expect(positionenBreite(741)).toBe("schmal");
    expect(positionenBreite(840)).toBe("schmal");
    expect(positionenBreite(841)).toBe("mittel");
    expect(positionenBreite(1179)).toBe("mittel");
    expect(positionenBreite(1180)).toBe("breit");
    expect(positionenBreite(1400)).toBe("breit");
  });

  it("nutzt keinen CSS-Size-Container auf der Positionskarte (Chromium-159-Regression #2611)", () => {
    const css = readFileSync(resolve(import.meta.dirname, "../styles.css"), "utf8");
    expect(css).not.toMatch(/positionen-beleg\s*\/\s*inline-size/);
    expect(css).not.toMatch(/@container\s+positionen-beleg\b/);
  });
});
