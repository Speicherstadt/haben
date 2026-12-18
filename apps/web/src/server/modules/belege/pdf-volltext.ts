import { isPdfError, type PageText } from "@speicherstadt/pdf";
import { mitPdf } from "../../pdf-leser.ts";

const TIMEOUT_MS = 60_000;
export const MAX_SEITEN = 50;
export const MAX_BYTES = 1_000_000;

/** Unter so vielen Buchstaben und Ziffern hat das PDF keinen brauchbaren Text: ein Scan mit Stempel oder Seitenzahl */
const MIN_ZEICHEN = 40;

export interface PdfVolltext {
  /** null: keine Textebene (Scan), beschädigt oder geschützt */
  text: string | null;
  gekuerzt: boolean;
}

/** Bei einem Ausfall des Lesers bleibt die Datei für den nächsten Lauf offen. */
export type PdfZuVolltext = (pdf: Uint8Array) => Promise<PdfVolltext | "datei-offen" | "leser-nicht-verfuegbar">;

/** Die Suche braucht nur die Wörter. PostgreSQL speichert kein NUL in text. */
function seitentext(seite: PageText): string {
  const woerter = seite.lines.flatMap((zeile) => zeile.words.map((wort) => wort.text));
  return [...woerter, ...(seite.diagonalLines ?? [])].join(" ").replaceAll("\0", "").replace(/\s+/g, " ").trim();
}

export const pdfVolltext: PdfZuVolltext = async (pdf) => {
  try {
    return await mitPdf(pdf, TIMEOUT_MS, async (leser, quelle, signal) => {
      const pages = await leser.pageCount(quelle, { signal });
      const teile: string[] = [];
      // let: Das Bytebudget gilt über alle Seiten, ohne den ganzen Text im Speicher zu sammeln.
      let rest = MAX_BYTES;
      // let: Auch eine einzelne Seite kann die Wortgrenze des Lesers erreichen.
      let gekuerzt = pages > MAX_SEITEN;
      // let: Nur bis zur ersten Seite lesen, die das Bytebudget überschreitet.
      for (let nr = 1; nr <= Math.min(pages, MAX_SEITEN); nr++) {
        const seite = await leser.pageText(quelle, nr, { signal, includeDiagonal: true });
        gekuerzt ||= seite.truncated;
        const inhalt = seitentext(seite);
        if (!inhalt) continue;
        const teil = teile.length ? ` ${inhalt}` : inhalt;
        const bytes = Buffer.byteLength(teil);
        if (bytes > rest) {
          // encodeInto schreibt nur vollständige UTF-8-Zeichen.
          const puffer = new Uint8Array(rest);
          const { read } = new TextEncoder().encodeInto(teil, puffer);
          teile.push(teil.slice(0, read));
          gekuerzt = true;
          break;
        }
        teile.push(teil);
        rest -= bytes;
      }
      const text = teile.join("");
      if ((text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < MIN_ZEICHEN) return { text: null, gekuerzt };
      return { text, gekuerzt };
    });
  } catch (fehler) {
    if (!isPdfError(fehler)) return "leser-nicht-verfuegbar";
    // Nur dauerhafte Dateifehler abschließen. Keine Fehlermeldung mit Beleginhalt weitergeben. memory gilt dem Dokument
    // allein (README des Bausteins), ein neuer Versuch scheiterte wieder.
    if (["unreadable", "password", "page", "too-large", "memory"].includes(fehler.code)) return { text: null, gekuerzt: false };
    // Nach dem Abbruch eines einzelnen Auftrags startet der Leser für die nächste Datei neu. timeout zählt auch das
    // Warten auf den Leser mit (mitPdf).
    if (["timeout", "crashed"].includes(fehler.code)) return "datei-offen";
    return "leser-nicht-verfuegbar";
  }
};
