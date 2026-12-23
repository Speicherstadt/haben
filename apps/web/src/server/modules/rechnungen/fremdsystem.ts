import { z } from "zod";
import type { Tx } from "../../db/index.ts";

/** Das Original muss ein PDF sein; die Kennung steht in den ersten Bytes */
export function looksLikePdf(bytes: Uint8Array): boolean {
  return new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-");
}

/** Läuft in der Transaktion, die die übernommene Rechnung bucht; wirft sie, entsteht keine Rechnung */
export type NachDemBuchen = (tx: Tx, invoiceId: string) => Promise<void>;

/**
 * Nummer aus dem Fremdsystem; sie bleibt unverändert und wird Teil von Buchungstexten. Auch „/“ und „\“ gehen (#3491):
 * Die Rechnung ist schon verschickt, die Nummer lässt sich nicht ändern. In Dateinamen bereinigt sie `fileSafe`, im Archiv `safeName`.
 */
export const fremdNummerSchema = z
  .string()
  .trim()
  .min(1, "Rechnungsnummer fehlt")
  .max(100)
  .regex(/^\P{Cc}+$/u, "Rechnungsnummer ohne Steuerzeichen");
