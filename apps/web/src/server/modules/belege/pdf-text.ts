import type { TextLine } from "@haben/core";
import { mitPdf } from "../../pdf-leser.ts";

/** Eigene Rechnungen sind kurz; Fußzeilen stehen auf jeder Seite, die ersten Seiten genügen */
const MAX_PAGES = 5;
const TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 20 * 1024 * 1024;

export type PdfToText = (pdf: Uint8Array) => Promise<TextLine[] | null>;

/** Spalten bleiben getrennt: Anschrift und Infoblock können auf gleicher Höhe stehen. */
export const pdfTextLines: PdfToText = async (pdf) => {
  try {
    return await mitPdf(pdf, TIMEOUT_MS, async (reader, source, signal) => {
      const info = await reader.info(source);
      const lines: TextLine[] = [];
      // let: Textmenge schon beim Lesen begrenzen.
      let bytes = 0;
      // let: Seiten nacheinander lesen, damit nach einem Abbruch keine weiteren Aufträge warten.
      for (let page = 1; page <= Math.min(info.pages, MAX_PAGES); page++) {
        signal.throwIfAborted();
        const data = await reader.pageText(source, page);
        // Ohne vollständige Angaben könnten Gegenhinweise auf den Empfänger fehlen.
        if (data.truncated) return null;
        for (const { words } of data.lines) {
          const text = words
            .map((word) => word.text)
            .join(" ")
            .trim();
          if (!text) continue;
          bytes += Buffer.byteLength(text);
          if (bytes > MAX_OUTPUT) return null;
          const left = Math.min(...words.map((word) => word.x)) / data.width;
          const top = Math.min(...words.map((word) => word.y)) / data.height;
          lines.push({ page, text, left, top });
        }
      }
      return lines.length > 0 ? lines : null;
    });
  } catch {
    // Die Erkennung ist optional. Auch bei einem Lesefehler bleibt der Upload möglich.
    return null;
  }
};
