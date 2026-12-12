import { periodRange, type VatPeriod } from "@haben/core";
import { MAX_DOCUMENT_SIZE } from "../../grenzen.ts";
import { sniff } from "../../storage.ts";

/*
 * Was die Abgabevermerke der Voranmeldung (vermerk.ts) und der Zusammenfassenden Meldung (zm-vermerk.ts) gleich prüfen:
 * den Tag der Abgabe und das Übermittlungsprotokoll als PDF.
 */

/** Was gegen den Tag der Abgabe spricht, oder null */
export function abgabetagProblem(filedOn: string, period: VatPeriod, heute: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(filedOn) || Number.isNaN(Date.parse(filedOn))) return "Tag der Abgabe fehlt.";
  if (filedOn > heute) return "Tag der Abgabe darf nicht in der Zukunft liegen.";
  if (filedOn < periodRange(period).start) return "Tag der Abgabe darf nicht vor Beginn des Zeitraums liegen.";
  return null;
}

/** Was gegen die Datei des Protokolls spricht, oder null */
export function protokollProblem(bytes: Uint8Array): string | null {
  if (bytes.byteLength === 0) return "Die Datei des Protokolls ist leer.";
  if (bytes.byteLength > MAX_DOCUMENT_SIZE) return "Das Protokoll ist größer als 20 MB.";
  if (sniff(bytes)?.kind !== "pdf") return "Das Übermittlungsprotokoll muss eine PDF-Datei sein.";
  return null;
}

/** Dateiname des Protokolls ohne Pfad und Steuerzeichen, mit der Endung .pdf */
export function protocolFilename(raw: string): string {
  const name = (raw.split(/[\\/]/).pop() ?? "")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Steuerzeichen gehören nicht in einen Dateinamen
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 200);
  if (!name) return "Übermittlungsprotokoll.pdf";
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}
