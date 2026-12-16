import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { MAX_BYTES, MAX_SEITEN, pdfVolltext, volltextAusAusgabe } from "./pdf-volltext.ts";
import { textPdf } from "./test-text-pdf.ts";

/** Ob pdftotext (poppler-utils) da ist, wie im Dev-Container und in der CI; ohne fallen die Tests damit aus */
const hasPdftotext = (() => {
  try {
    execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

const seite = (wort: string) => `${wort} Wartung der Heizungsanlage im Objekt Nordflügel laut Auftrag vom Oktober.`;

describe("Textebene eines PDFs für die Suche (#2160)", () => {
  it("fasst Seiten und Leerraum zu einem Text zusammen und lässt NUL weg", () => {
    expect(volltextAusAusgabe(`${seite("Erste")}\n\n  Zeile\f${seite("Zweite")}\0\f`)).toEqual({
      text: `${seite("Erste")} Zeile ${seite("Zweite")}`,
      gekuerzt: false,
    });
  });

  it("gibt bei einem Scan mit Stempel oder Seitenzahl keinen Text", () => {
    expect(volltextAusAusgabe("Seite 1\f\f  \f")).toEqual({ text: null, gekuerzt: false });
    expect(volltextAusAusgabe("")).toEqual({ text: null, gekuerzt: false });
  });

  it("nimmt höchstens 50 Seiten und meldet, dass mehr da war", () => {
    const seiten = Array.from({ length: MAX_SEITEN + 1 }, (_, i) => seite(`Seite${i + 1}`));
    const { text, gekuerzt } = volltextAusAusgabe(`${seiten.join("\f")}\f`);
    expect(gekuerzt).toBe(true);
    expect(text).toContain("Seite50 ");
    expect(text).not.toContain("Seite51");
    expect(volltextAusAusgabe(`${seiten.slice(0, MAX_SEITEN).join("\f")}\f`).gekuerzt).toBe(false);
  });

  it("kürzt auf 1 MB, ohne ein Zeichen zu zerschneiden", () => {
    const { text, gekuerzt } = volltextAusAusgabe("ä".repeat(MAX_BYTES));
    expect(gekuerzt).toBe(true);
    expect(new TextEncoder().encode(text!).byteLength).toBe(MAX_BYTES);
    expect(text).toMatch(/^ä+$/);
  });

  it.skipIf(!hasPdftotext)("liest ein PDF mit pdftotext aus, ein PDF ohne Text oder ein kaputtes gibt keinen", async () => {
    expect(await pdfVolltext(textPdf([seite("Hausmeisterdienst Lindenhof"), "Zweite Seite mit Gewährleistung und Abnahmeprotokoll"]))).toEqual({
      text: `${seite("Hausmeisterdienst Lindenhof")} Zweite Seite mit Gewährleistung und Abnahmeprotokoll`,
      gekuerzt: false,
    });
    expect(await pdfVolltext(textPdf(["", ""]))).toEqual({ text: null, gekuerzt: false });
    expect(await pdfVolltext(new TextEncoder().encode("%PDF-1.4 kaputt"))).toEqual({ text: null, gekuerzt: false });
  });
});
