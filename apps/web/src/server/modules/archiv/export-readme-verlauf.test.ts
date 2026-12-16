import { describe, expect, it } from "vitest";
import { readme } from "./export-readme.ts";

// #2377, #2378: Die README des Jahresarchivs nennt Tags, Verlauf, Notizen und Kontaktfelder aus sevDesk
describe("README des Jahresarchivs", () => {
  it("nennt den Ordner sevdesk/ mit Verlauf, Kontaktnotizen und Kontaktfeldern und die Spalte Tags", () => {
    const text = readme(2025, new Date("2026-01-15T10:00:00Z"), undefined);
    for (const name of ["sevdesk/", "verlauf.csv", "kontaktnotizen.txt", "kontaktfelder.csv", "Spalte Tags"]) expect(text).toContain(name);
  });
});
