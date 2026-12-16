import { describe, expect, it } from "vitest";
import { fileSafe, invoiceFilename } from "./dateiname.ts";

/** Dateinamen der festgeschriebenen Rechnung in E-Mail und Download (#2400) */

const rechnung = { kind: "rechnung", variant: null, number: "RE-2026-001", language: "de", format: "zugferd" } as const;

describe("Dateiname einer festgeschriebenen Rechnung", () => {
  it("nennt die Belegart in der Sprache der Rechnung, wie der Entwurf", () => {
    expect(invoiceFilename(rechnung, "pdf")).toBe("Rechnung-RE-2026-001.pdf");
    expect(invoiceFilename({ ...rechnung, language: "en" }, "pdf")).toBe("Invoice-RE-2026-001.pdf");
    expect(invoiceFilename({ ...rechnung, kind: "storno" }, "pdf")).toBe("Stornorechnung-RE-2026-001.pdf");
    expect(invoiceFilename({ ...rechnung, kind: "storno", language: "en" }, "pdf")).toBe("Cancellation-invoice-RE-2026-001.pdf");
    expect(invoiceFilename({ ...rechnung, kind: "korrektur", language: "en" }, "pdf")).toBe("Corrective-invoice-RE-2026-001.pdf");
    expect(invoiceFilename({ ...rechnung, variant: "abschlag" }, "pdf")).toBe("Abschlagsrechnung-RE-2026-001.pdf");
    expect(invoiceFilename({ ...rechnung, variant: "schluss", language: "en" }, "pdf")).toBe("Final-invoice-RE-2026-001.pdf");
  });

  it("ersetzt Zeichen, die in Dateinamen nicht gehen, in der Nummer durch einen Bindestrich", () => {
    // Nummern aus dem Umzug oder einem Fremdsystem folgen nicht dem eigenen Nummernformat
    expect(invoiceFilename({ ...rechnung, number: "RE/2026/1", language: "en" }, "pdf")).toBe("Invoice-RE-2026-1.pdf");
    expect(invoiceFilename({ ...rechnung, number: 'A:1 *2?"3<4>|5\\6' }, "pdf")).toBe("Rechnung-A-1-2-3-4-5-6.pdf");
  });

  it("hängt beim XML das Format an", () => {
    expect(invoiceFilename({ ...rechnung, format: "xrechnung-cii" }, "xml")).toBe("Rechnung-RE-2026-001-cii.xml");
    expect(invoiceFilename({ ...rechnung, number: "RE/2026/1", language: "en", format: "xrechnung-ubl" }, "xml")).toBe("Invoice-RE-2026-1-ubl.xml");
    // ZUGFeRD trägt CII im PDF
    expect(invoiceFilename(rechnung, "xml")).toBe("Rechnung-RE-2026-001-cii.xml");
  });

  it("fasst mehrere unerlaubte Zeichen und Leerraum zu einem Bindestrich zusammen", () => {
    expect(fileSafe("Partial invoice")).toBe("Partial-invoice");
    expect(fileSafe("RE // 2026")).toBe("RE-2026");
  });
});
