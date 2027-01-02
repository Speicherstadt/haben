import { z } from "zod";
import type { Tx } from "../../db/index.ts";
import { sichtbareNummer } from "./fremdrechnung-zeichen.ts";

/** Ein PDF trägt die Kennung in den ersten Bytes; ein XML, das sie etwa in einem Kommentar nennt, ist keines (#4203) */
export function looksLikePdf(bytes: Uint8Array): boolean {
  const kopf = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  // Beginnt die Datei mit „<“, auch hinter einem BOM, ist sie Markup, etwa ein XML, das mit einem Kommentar anfängt
  return !/^(\xEF\xBB\xBF)?\s*</.test(kopf) && kopf.includes("%PDF-");
}

/** Läuft in der Transaktion, die die übernommene Rechnung bucht; wirft sie, entsteht keine Rechnung */
export type NachDemBuchen = (tx: Tx, invoiceId: string) => Promise<void>;

/** Nummer, wie die REST-API sie nennt; unsichtbare Zeichen nimmt erst der Vorschlag heraus, damit er sie nennen kann */
export const gelieferteNummerSchema = z
  .string()
  .trim()
  .min(1, { error: "Rechnungsnummer fehlt", abort: true })
  .max(100)
  .regex(/^\P{Cc}+$/u, { error: "Rechnungsnummer ohne Steuerzeichen", abort: true })
  .refine((nummer) => sichtbareNummer(nummer) !== "", "Rechnungsnummer fehlt");

/**
 * Nummer aus dem Fremdsystem; sie bleibt bis auf unsichtbare Zeichen (#4418) unverändert und wird Teil von Buchungstexten.
 * Auch „/“ und „\“ gehen (#3491): Die Rechnung ist schon verschickt, die Nummer lässt sich nicht ändern. In Dateinamen
 * bereinigt sie `fileSafe`, im Archiv `safeName`.
 */
export const fremdNummerSchema = gelieferteNummerSchema.overwrite(sichtbareNummer);
