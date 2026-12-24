import type { ExportPart } from "@haben/import";
import { reportInternalError, userMessage } from "../../errors.ts";
import { sha256Of } from "../../storage.ts";
import { bbStapel, startBuchhaltungsbutlerImport } from "../archiv/index.ts";
import { type JournalAuswahl, journalBuchenVorbereiten, type JournalFaelle, journalVorschau } from "./datev-journal.ts";
import { stapelLesen } from "./datev-paket.ts";
import { ExternalImportError } from "./external-validation.ts";

/* BuchhaltungsButler-Export in einem Schritt archivieren und buchen; das Buchen selbst ist für alle Stapel gleich (datev-journal.ts) */

/** Quellname im Journal, derselbe wie `--quelle` in docs/belegimport.md */
export const BHB_QUELLE = "BuchhaltungsButler";

const auswahl = (parts: ExportPart[]): JournalAuswahl => ({
  teile: [{ stack: stapelLesen(bbStapel(parts)), quelle: BHB_QUELLE }],
  eingaben: parts.map((p) => sha256Of(p.bytes)),
});

export const bhbJournalVorschau = async (actor: string, parts: ExportPart[], faelle: JournalFaelle) => journalVorschau(actor, auswahl(parts), faelle);

/**
 * Archiviert die Belege und bucht den Stapel, in zwei Schritten: Das Archiv legt schon Vorhandenes nicht doppelt an, das
 * Journal bucht alles oder nichts. Scheitert das Buchen, holt ein neuer Lauf nur das Buchen nach. Passen Dateien oder Fälle
 * nicht zur Vorschau, wird auch nichts archiviert.
 */
export async function bhbImportMitJournal(actor: string, parts: ExportPart[], angaben: { faelle: JournalFaelle; pruefwert: string }) {
  const buchen = await journalBuchenVorbereiten(auswahl(parts), angaben);
  const archiv = await startBuchhaltungsbutlerImport(actor, parts, { ohneBelege: true });
  try {
    return { ...archiv, journal: await buchen(actor) };
  } catch (error) {
    const grund = userMessage(error) ?? reportInternalError("BuchhaltungsButler: Buchen fehlgeschlagen", error);
    throw new ExternalImportError(
      `Der Export ist archiviert, gebucht ist nichts: ${grund} Behebe den Grund und rechne die Zahlen neu, oder lade denselben Export später noch einmal hoch.`,
      { cause: error },
    );
  }
}
