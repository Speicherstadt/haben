import { describe, expect, it } from "vitest";
import type { PdfToImages } from "./pdf-pages.ts";
import { hasPdftoppm, textPdf } from "./test-text-pdf.ts";
import { vorschaubild, vorschaubilder } from "./vorschaubild.ts";

const zaehlend = () => {
  const aufrufe: string[] = [];
  const wandeln: PdfToImages = async (pdf, seiten, kante) => {
    aufrufe.push(`${pdf[0]}:${seiten}:${kante}`);
    return { pages: [pdf], truncated: false };
  };
  return { aufrufe, bild: vorschaubilder(wandeln, 2) };
};
const datei = (n: number) => async () => new Uint8Array([n]);

describe("Vorschaubild der Listen (#2253)", () => {
  it("wandelt nur die erste Seite klein um und behält das Bild", async () => {
    const { aufrufe, bild } = zaehlend();
    await bild("a", datei(1));
    await bild("a", datei(1));
    expect(aufrufe).toEqual(["1:1:160"]);
  });

  it("verdrängt das am längsten nicht benutzte Bild", async () => {
    const { aufrufe, bild } = zaehlend();
    for (const n of [1, 2, 1, 3, 1, 2]) await bild(`k${n}`, datei(n));
    expect(aufrufe.map((a) => a[0])).toEqual(["1", "2", "3", "2"]);
  });

  it("wandelt höchstens zwei PDFs zugleich um", async () => {
    let jetzt = 0;
    let hoechstens = 0;
    const bild = vorschaubilder(async (pdf) => {
      hoechstens = Math.max(hoechstens, ++jetzt);
      await new Promise((weiter) => setTimeout(weiter, 5));
      jetzt--;
      return { pages: [pdf], truncated: false };
    });
    await Promise.all([1, 2, 3, 4, 5].map((n) => bild(`k${n}`, datei(n))));
    expect(hoechstens).toBe(2);
  });

  it("wandelt eine Datei, die gerade umgewandelt wird oder wartet, nicht ein zweites Mal um", async () => {
    const aufrufe: number[] = [];
    const bild = vorschaubilder(async (pdf) => {
      aufrufe.push(pdf[0]!);
      await new Promise((weiter) => setTimeout(weiter, 5));
      return { pages: [pdf], truncated: false };
    });
    await Promise.all([1, 2, 3, 3, 1].map((n) => bild(`k${n}`, datei(n))));
    expect(aufrufe).toEqual([1, 2, 3]);
  });

  it.skipIf(!hasPdftoppm)("liefert ein PNG und wirft bei einem beschädigten PDF", async () => {
    const png = await vorschaubild("echt", async () => new Uint8Array(textPdf(["Rechnung 1"])));
    expect([...png.slice(1, 4)]).toEqual([...Buffer.from("PNG")]);
    await expect(vorschaubild("kaputt", async () => new Uint8Array([1, 2, 3]))).rejects.toThrow();
  });
});
