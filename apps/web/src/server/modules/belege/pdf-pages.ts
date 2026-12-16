import { sha256Of } from "@speicherstadt/gobd-kern/dateispeicher";
import { PdfError } from "@speicherstadt/pdf";
import { ExtractionError } from "./extraction-schema.ts";
import { pdfDienst } from "./pdf-dienst.ts";
import { seitenAlsPng } from "./pdf-png.ts";

/** Längere Seite in Pixeln: A4 wird rund 1130 × 1600, genug für Kassenzettel und Kleingedrucktes */
const SCALE_TO = 1600;
const TIMEOUT_MS = 60_000;

export interface PageImages {
  /** PNG je Seite, in Seitenfolge */
  pages: Uint8Array[];
  /** Das PDF hat mehr Seiten als umgewandelt wurden */
  truncated: boolean;
}

/** `scaleTo`: längere Seite in Pixeln, ohne Angabe die Größe für die Auslesung */
export type PdfToImages = (pdf: Uint8Array, maxPages: number, scaleTo?: number) => Promise<PageImages>;

export const pdfToPageImages: PdfToImages = async (pdf, maxPages, scaleTo = SCALE_TO) => {
  const zeitlimit = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const { leser, ende } = pdfDienst();
    const quelle = { key: sha256Of(pdf), load: () => pdf };
    const signal = AbortSignal.any([ende.signal, zeitlimit]);
    // Das Zeitlimit gilt auch in der Warteschlange. Der gemeinsame Leser arbeitet für andere Belege weiter.
    const abbruch = new Promise<never>((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
    return await Promise.race([seitenAlsPng(leser, quelle, maxPages, scaleTo, signal), abbruch]);
  } catch (error) {
    // Meldungen des Lesers können Beleginhalt enthalten.
    if (zeitlimit.aborted || (error instanceof PdfError && error.code === "timeout")) {
      throw new ExtractionError("Das PDF ließ sich nicht rechtzeitig in Bilder umwandeln.", "pdf-zeitueberschreitung");
    }
    if (error instanceof PdfError && error.code === "busy") {
      throw new ExtractionError("Der PDF-Leser ist gerade ausgelastet. Bitte später erneut auslesen.", "pdf-ausgelastet");
    }
    throw new ExtractionError("Das PDF ließ sich nicht in Bilder umwandeln. Ist es beschädigt oder mit einem Passwort geschützt?", "pdf-unlesbar");
  }
};
