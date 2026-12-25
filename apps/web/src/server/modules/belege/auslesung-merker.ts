import type { schema } from "../../db/index.ts";

/** Schlüssel in `documents.extraction` für den Zeitpunkt der Auslesung (ISO 8601); ältere Auslesungen haben ihn nicht */
export const EXTRACTED_AT = "extractedAt";

/** Zeitpunkt der letzten Auslesung aus `documents.extraction`, null ohne Angabe */
export function extractedAt(extraction: Record<string, unknown> | null): string | null {
  const value = extraction?.[EXTRACTED_AT];
  return typeof value === "string" ? value : null;
}

/** Schlüssel in `documents.extraction`: Die Datei ist eine E-Rechnung, auch wenn danach die KI sie ausgelesen hat (#4058) */
export const E_RECHNUNG = "eRechnung";

/** Hat Haben die Datei als E-Rechnung erkannt? Eine XML-Datei zählt auch dann, wenn sie sich nicht lesen ließ */
export function istERechnung(doc: Pick<typeof schema.documents.$inferSelect, "extractedBy" | "mimeType" | "extraction">): boolean {
  return doc.extractedBy === "zugferd" || doc.extractedBy === "xrechnung" || doc.mimeType === "application/xml" || doc.extraction?.[E_RECHNUNG] === true;
}
