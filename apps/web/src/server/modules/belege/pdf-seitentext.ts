import { MAX_TEXT_CHARS } from "../../../lib/belegauslesung.ts";
import { tabellenText, zelltext } from "../../pdf-tabellen.ts";

const SEPARATOR = "\n\n";
const SHORTENED = "\n[… gekürzt]";

/** Unter so vielen Buchstaben und Ziffern ist eine Seite ohne brauchbaren Text: Stempel, Wasserzeichen, Seitenzahl */
const MIN_CHARS_PER_PAGE = 40;

export type PdfToPageTexts = (pdf: Uint8Array, maxPages?: number) => Promise<{ pages: string[]; truncated: boolean; cut?: boolean } | null>;

/** Für die Tokenschätzung zählt das angegebene Seitenlimit. Für den Modelltext zählt der Platz in der Anfrage. */
export const pdfPageTexts: PdfToPageTexts = (pdf, maxPages) => {
  // let: Nur brauchbarer Text samt Seitenüberschriften und Trennzeilen verbraucht Platz.
  let remainingChars = MAX_TEXT_CHARS;
  function textLimitReached(page: string, pageNumber: number) {
    const part = modelPage(page, pageNumber);
    if (part) remainingChars -= part.length + (remainingChars === MAX_TEXT_CHARS ? 0 : SEPARATOR.length);
    return remainingChars <= 0;
  }
  return tabellenText(
    pdf,
    maxPages ?? Infinity,
    (rows) => rows.map(({ cells }) => cells.map(zelltext).join("  ")).join("\n"),
    maxPages === undefined ? textLimitReached : undefined,
  );
};

function modelPage(page: string, pageNumber: number) {
  if ((page.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < MIN_CHARS_PER_PAGE) return null;
  return `--- Seite ${pageNumber} ---\n${page.replace(/[ \t]+$/gm, "").trim()}`;
}

/**
 * Text für das Modell: die Seiten mit brauchbarem Text, je mit „--- Seite n ---“ davor, damit das Modell die Reihenfolge
 * kennt. missingPages nennt die Seiten ohne, cut eine Kürzung; beides kommt als Hinweis an den Beleg.
 */
export function textForModel(pages: string[]): { text: string | null; missingPages: number[]; cut: boolean } {
  const missingPages: number[] = [];
  const parts: string[] = [];
  for (const [i, page] of pages.entries()) {
    const part = modelPage(page, i + 1);
    if (part) parts.push(part);
    else missingPages.push(i + 1);
  }
  if (parts.length === 0) return { text: null, missingPages, cut: false };
  const text = parts.join(SEPARATOR);
  if (text.length <= MAX_TEXT_CHARS) return { text, missingPages, cut: false };
  return { text: text.slice(0, MAX_TEXT_CHARS - SHORTENED.length) + SHORTENED, missingPages, cut: true };
}
