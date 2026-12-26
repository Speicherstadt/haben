import { describe, expect, it } from "vitest";
import { fileResponse } from "./file-response.ts";
import { dateiPruefen } from "./modules/bank/datei-pruefen.ts";
import { belegDateiname } from "./modules/belege/belegdatei.ts";
import { protocolFilename } from "./modules/umsatzsteuer/vermerk-protokoll.ts";
import { attachmentFilename } from "./pdf-anhang.ts";

/** Richtungszeichen drehen die Anzeige eines Dateinamens um: Die Endung, die man liest, ist dann nicht die der Datei */
const GEDREHT = "Rechnung\u202efdp\u2066.pdf";
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

describe("Dateinamen von außen ohne Steuer- und Richtungszeichen", () => {
  it("beim Ablegen als Anhang, Kontoauszug und Kassenbeleg", () => {
    expect(attachmentFilename(GEDREHT)).toBe("Rechnungfdp.pdf");
    expect(attachmentFilename("\u202e")).toBe("Anhang.pdf");
    expect(dateiPruefen({ bytes: PDF, filename: GEDREHT }, "Kontoauszug").filename).toBe("Rechnungfdp.pdf");
  });

  it("beim Ausliefern, auch für Dateien, die schon so gespeichert sind", () => {
    const header = fileResponse(PDF, { mimeType: "application/pdf", filename: GEDREHT }, true).headers.get("Content-Disposition");
    expect(header).toBe("attachment; filename*=UTF-8''Rechnungfdp.pdf");
    // Andere Schriften und zusammengesetzte Emoji bleiben ganz
    const emoji = fileResponse(PDF, { mimeType: "application/pdf", filename: "חשבונית 👩‍💻.pdf" }, true).headers.get("Content-Disposition")!;
    expect(decodeURIComponent(emoji.split("''")[1]!)).toBe("חשבונית 👩‍💻.pdf");
  });

  it("im Übermittlungsprotokoll der Voranmeldung", () => {
    expect(protocolFilename(`C:\\Ablage\\${GEDREHT}`)).toBe("Rechnungfdp.pdf");
    expect(protocolFilename("Protokoll\u0085\u200f")).toBe("Protokoll.pdf");
    expect(protocolFilename("\u202e")).toBe("Übermittlungsprotokoll.pdf");
  });
});

describe("Lange Dateinamen von außen", () => {
  /** Ein Emoji zählt in JavaScript zwei Zeichen; der Schnitt nach `davor` + 1 fiele mitten hinein */
  const lang = (davor: number) => `${"a".repeat(davor)}😀abc`;

  it("werden nicht mitten in einem Emoji geschnitten", () => {
    expect(belegDateiname(lang(195), "pdf")).toBe(`${"a".repeat(195)}.pdf`);
    expect(belegDateiname(lang(194), "pdf")).toBe(`${"a".repeat(194)}😀.pdf`);
    expect(attachmentFilename(lang(199))).toBe(`${"a".repeat(199)}.pdf`);
    expect(protocolFilename(lang(199))).toBe(`${"a".repeat(199)}.pdf`);
    // Der Kontoauszug behält das Ende des Namens
    expect(dateiPruefen({ bytes: PDF, filename: `😀${"a".repeat(195)}.pdf` }, "Kontoauszug").filename).toBe(`${"a".repeat(195)}.pdf`);
  });

  it("lassen sich herunterladen", () => {
    for (const filename of [belegDateiname(lang(195), "pdf"), `${"a".repeat(9)}\ud83d.pdf`]) {
      const header = fileResponse(PDF, { mimeType: "application/pdf", filename }, true).headers.get("Content-Disposition");
      expect(header).toMatch(/^attachment; filename\*=UTF-8''a+\.pdf$/);
    }
  });
});
