import { legalInfo, DEFAULT_OPTIONS } from "@haben/core";
import { ciiXml } from "@speicherstadt/einvoice/cii";
import { ublXml } from "@speicherstadt/einvoice/ubl";
import { describe, expect, it } from "vitest";
import { toEInvoiceData } from "./daten.ts";
import { footerData } from "./pdf.ts";
import { sampleDocument } from "./samples.ts";

describe("e.K.-Geschäftsbriefdaten und E-Rechnung (#677)", () => {
  it.each(["e.K.", "e.Kfm.", "e.Kfr."])("erhält %s und gibt Registerangaben ohne Geschäftsführung aus", (zusatz) => {
    const doc = sampleDocument();
    const name = `Mustermann Werkzeug ${zusatz}`;
    doc.seller = {
      ...doc.seller,
      name,
      legalInfo: legalInfo({
        name,
        rechtsform: "ek",
        sitz: "Bremen",
        ort: "Hamburg",
        registergericht: "Amtsgericht Bremen",
        registernummer: "HRA 12345",
        geschaeftsfuehrer: "Alt",
        aufsichtsratVorsitz: "Alt",
      }),
    };
    const fuss = footerData(doc.seller);
    expect(fuss.legal).toContain("Ort der Handelsniederlassung: Bremen");
    expect(fuss.legal).toContain("Amtsgericht Bremen, HRA 12345");
    expect(fuss.legal).not.toMatch(/Geschäftsführung|Aufsichtsrats|Gesellschaft/);
    const eigenes = footerData(doc.seller, undefined, {
      options: { ...DEFAULT_OPTIONS, footerCustom: true, footerColumns: ["{firma}", "{rechtsform}\n{sitz}\n{registergericht}\n{registernummer}"] },
    });
    expect(eigenes.legal).toBeNull();
    expect(eigenes.footer.flat()).toContain(name);
    for (const xml of [ciiXml(toEInvoiceData(doc), "factur-x"), ublXml(toEInvoiceData(doc))]) {
      expect(xml).toContain(name);
      expect(xml).toContain("HRA 12345");
      expect(xml).toContain("Ort der Handelsniederlassung: Bremen");
      expect(xml).not.toContain("Geschäftsführung");
    }
  });
});
