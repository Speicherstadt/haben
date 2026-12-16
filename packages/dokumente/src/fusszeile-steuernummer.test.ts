import { DEFAULT_OPTIONS } from "@haben/core";
import { describe, expect, it } from "vitest";
import { footerColumns, pdfData } from "./pdf.ts";
import { sampleDocument, sampleSeller } from "./samples.ts";

/** TDD-Review #420: Die Pflichtangaben müssen auf dem Blatt stehen, nicht nur als Platzhalter in den Spalten */
const eigene = (footerColumns: string[]) => ({ ...sampleDocument(), options: { ...DEFAULT_OPTIONS, footerColumns } });
const ohneQr = (data: ReturnType<typeof pdfData>) => {
  const { qr: _qr, ...rest } = data;
  return JSON.stringify(rest);
};

describe("Eigene Fußzeile und Steuernummer (§ 14 Abs. 4 Nr. 2 UStG)", () => {
  it("nennt die USt-IdNr., wenn die Vorlage nur {steuernummer} hat und die Firma nur eine USt-IdNr. führt", () => {
    const doc = { ...eigene(["{firma}", "Steuernummer {steuernummer}"]), seller: { ...sampleSeller, steuernummer: "" } };
    expect(ohneQr(pdfData(doc))).toContain(sampleSeller.ustId!);
  });

  it("hängt die WEEE-Reg.-Nr. an die letzte Spalte, auch in der automatischen Fußzeile", () => {
    const seller = { ...sampleSeller, weeeNummer: "DE 12345678" };
    expect(footerColumns(seller).at(-1)).toContain("WEEE-Reg.-Nr. DE 12345678");
    const doc = { ...eigene(["{firma}", "Steuernummer {steuernummer}"]), seller };
    expect(ohneQr(pdfData(doc))).toContain("WEEE-Reg.-Nr. DE 12345678");
    expect(ohneQr(pdfData({ ...doc, seller: sampleSeller }))).not.toContain("WEEE");
  });
});
