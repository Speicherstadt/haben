import { isPdfError } from "@speicherstadt/pdf";
import { tabellenText, zelltext } from "../../pdf-tabellen.ts";
import { ExtractionError } from "./extraction-schema.ts";

/** So viel Text geht höchstens an das Modell; ein Beleg braucht weit weniger, ein lokales Modell hat wenig Kontext */
export const MAX_TEXT_CHARS = 40_000;

/** Unter so vielen Buchstaben und Ziffern ist eine Seite ohne brauchbaren Text: Stempel, Wasserzeichen, Seitenzahl */
const MIN_CHARS_PER_PAGE = 40;

export type PdfToPageTexts = (pdf: Uint8Array, maxPages: number) => Promise<{ pages: string[]; truncated: boolean; cut?: boolean } | null>;

/**
 * Leere Seiten bleiben für die Seitennummern erhalten. Seitenlimit und gekürzte Texte haben getrennte Hinweise. Ist der
 * Leser ausgelastet, wirft es „pdf-ausgelastet“ wie die Seitenbilder; sonst gilt ein Lesefehler als PDF ohne Text.
 */
export const pdfPageTexts: PdfToPageTexts = async (pdf, maxPages) => {
  try {
    return await tabellenText(pdf, maxPages, (rows) => rows.map(({ cells }) => cells.map(zelltext).join("  ")).join("\n"));
  } catch (error) {
    if (isPdfError(error) && error.code === "busy") {
      throw new ExtractionError("Der PDF-Leser ist gerade ausgelastet. Bitte später erneut auslesen.", "pdf-ausgelastet");
    }
    throw error;
  }
};

const usable = (page: string) => (page.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= MIN_CHARS_PER_PAGE;

/**
 * Text für das Modell: die Seiten mit brauchbarem Text, je mit „--- Seite n ---“ davor, damit das Modell die Reihenfolge
 * kennt. missingPages nennt die Seiten ohne, cut eine Kürzung; beides kommt als Hinweis an den Beleg.
 */
export function textForModel(pages: string[]): { text: string | null; missingPages: number[]; cut: boolean } {
  const missingPages: number[] = [];
  const parts: string[] = [];
  for (const [i, page] of pages.entries()) {
    if (usable(page)) parts.push(`--- Seite ${i + 1} ---\n${page.replace(/[ \t]+$/gm, "").trim()}`);
    else missingPages.push(i + 1);
  }
  if (parts.length === 0) return { text: null, missingPages, cut: false };
  const text = parts.join("\n\n");
  return text.length > MAX_TEXT_CHARS ? { text: `${text.slice(0, MAX_TEXT_CHARS)}\n[… gekürzt]`, missingPages, cut: true } : { text, missingPages, cut: false };
}
