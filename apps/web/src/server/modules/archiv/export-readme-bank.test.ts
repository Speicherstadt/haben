import { describe, expect, it } from "vitest";
import { readme } from "./export-readme.ts";

// #472: Die README des Jahresarchivs nennt die Bankumsätze aus sevDesk und welche Tage fehlen
describe("README des Jahresarchivs", () => {
  it("nennt lexoffice/bankumsaetze.csv und die Regel für die Tage, die Haben selbst führt", () => {
    const text = readme(2025, new Date("2026-01-15T10:00:00Z"), undefined);
    expect(text).toContain("bankumsaetze.csv");
    expect(text).toMatch(/Zeitraum eines Kontoauszugs oder Abrufs/);
  });
});
