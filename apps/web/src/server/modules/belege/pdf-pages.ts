import { PdfError } from "@speicherstadt/pdf";
import { ExtractionError } from "./extraction-schema.ts";
import { mitPdf } from "../../pdf-leser.ts";
import { seitenAlsPng } from "../../pdf-png.ts";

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
  try {
    return await mitPdf(pdf, TIMEOUT_MS, (leser, quelle, signal) => seitenAlsPng(leser, quelle, maxPages, scaleTo, signal));
  } catch (error) {
    // Meldungen des Lesers können Beleginhalt enthalten.
    if (error instanceof PdfError && error.code === "timeout") {
      throw new ExtractionError("Das PDF ließ sich nicht rechtzeitig in Bilder umwandeln.", "pdf-zeitueberschreitung");
    }
    if (error instanceof PdfError && error.code === "busy") {
      throw new ExtractionError("Der PDF-Leser ist gerade ausgelastet. Bitte später erneut auslesen.", "pdf-ausgelastet");
    }
    throw new ExtractionError("Das PDF ließ sich nicht in Bilder umwandeln. Ist es beschädigt oder mit einem Passwort geschützt?", "pdf-unlesbar");
  }
};
