import { describe, expect, it } from "vitest";
import { fileResponse } from "./file-response.ts";
import { dateiPruefen } from "./modules/bank/datei-pruefen.ts";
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
});
