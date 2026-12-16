import type { Line, PageText } from "@speicherstadt/pdf";
import { mitPdf } from "../../pdf-leser.ts";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 20 * 1024 * 1024;

/** So viel Text geht höchstens an das Modell; ein Beleg braucht weit weniger, ein lokales Modell hat wenig Kontext */
export const MAX_TEXT_CHARS = 40_000;

/** Unter so vielen Buchstaben und Ziffern ist eine Seite ohne brauchbaren Text: Stempel, Wasserzeichen, Seitenzahl */
const MIN_CHARS_PER_PAGE = 40;

export type PdfToPageTexts = (pdf: Uint8Array, maxPages: number) => Promise<{ pages: string[]; truncated: boolean; cut?: boolean } | null>;

/** Die Position der ersten Wortmitte in Leserichtung, auch bei gedrehten Belegen. */
function tableCell({ words, rotation }: Line) {
  const word = words[0]!;
  const x = word.x + word.width / 2;
  const y = word.y + word.height / 2;
  const vertical = rotation === 90 || rotation === 270;
  const direction = rotation === 180 || rotation === 270 ? -1 : 1;
  return {
    rotation,
    row: direction * (vertical ? -x : y),
    column: direction * (vertical ? y : x),
    height: vertical ? word.width : word.height,
    text: words.map((w) => w.text).join(" "),
  };
}

/** MuPDF liefert Tabellenzellen als eigene Zeilen, teils spaltenweise. Kleine Höhenunterschiede innerhalb einer Zeile ausgleichen. */
function textFromPage(page: PageText): string {
  const cells = page.lines.map(tableCell).sort((a, b) => a.rotation - b.rotation || a.row - b.row);
  const rows: (typeof cells)[] = [];
  for (const cell of cells) {
    const last = rows.at(-1);
    const first = last?.[0];
    if (last && first && first.rotation === cell.rotation && cell.row - first.row <= Math.min(first.height, cell.height) / 3) {
      last.push(cell);
    } else rows.push([cell]);
  }
  return rows
    .map((row) =>
      row
        .sort((a, b) => a.column - b.column)
        .map((part) => part.text)
        .join("  "),
    )
    .join("\n");
}

/** Leere Seiten bleiben für die Seitennummern erhalten. Seitenlimit und gekürzte Texte haben getrennte Hinweise. */
export const pdfPageTexts: PdfToPageTexts = async (pdf, maxPages) => {
  try {
    return await mitPdf(pdf, TIMEOUT_MS, async (reader, source, signal) => {
      const info = await reader.info(source);
      const pages: string[] = [];
      // let: Größe beim Lesen begrenzen, ohne alle Wörter und Koordinaten im Speicher zu halten.
      let bytes = 0;
      // let: Die Wortgrenze des Lesers gilt je Seite, der Hinweis für das ganze Dokument.
      let cut = false;
      while (pages.length < Math.min(info.pages, maxPages)) {
        signal.throwIfAborted();
        const page = await reader.pageText(source, pages.length + 1);
        const text = textFromPage(page);
        bytes += Buffer.byteLength(text);
        if (bytes > MAX_OUTPUT) return null;
        cut ||= page.truncated;
        pages.push(text);
      }
      return { pages, truncated: info.pages > maxPages, cut };
    });
  } catch {
    // Ohne lesbare Textschicht kann ein Bildmodell den Beleg weiterhin auslesen.
    return null;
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
