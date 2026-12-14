import { eq, sql } from "drizzle-orm";
import type { Db, schema, Tx } from "../../db/index.ts";

/*
 * Stand eines Entwurfs von Rechnung, Angebot und Lieferschein: `xmin` der Zeile, also die Transaktion, die sie zuletzt
 * geschrieben hat (wie bei der Umsatzsteuer-Voranmeldung, vat.ts). Speichern und Festschreiben sind im Browser zwei
 * Aufrufe; dazwischen kann ein zweiter Tab oder die REST-API den Entwurf ändern. Das Festschreiben bekommt den Stand, den
 * die Person gespeichert oder geladen und im Dialog bestätigt hat, und bricht unter der Sperre des Entwurfs ab, wenn die
 * Zeile inzwischen jemand anderes geschrieben hat. Ohne Stand (REST-API, MCP, Serienrechnung) bleibt es wie bisher.
 */

type DraftTable = typeof schema.invoices | typeof schema.quotes | typeof schema.deliveryNoteDrafts;

/** Stand der Zeile; null, wenn es sie nicht gibt. In einer Transaktion nach dem Schreiben gelesen ist es deren eigener */
export async function draftVersion(q: Db | Tx, table: DraftTable, id: string): Promise<string | null> {
  const [row] = await q
    .select({ version: sql<string>`${table}.xmin::text` })
    .from(table as typeof schema.invoices)
    .where(eq(table.id, id));
  return row?.version ?? null;
}

export const DRAFT_CHANGED =
  "Der Entwurf wurde zwischenzeitlich geändert, etwa in einem anderen Tab. Lade die Seite neu und prüfe ihn, bevor du festschreibst.";

/** Unter der Sperre des Entwurfs aufrufen (lockDraft); ohne erwarteten Stand prüft es nichts */
export async function assertDraftVersion(tx: Tx, table: DraftTable, id: string, expected: string | undefined, error: (message: string) => Error) {
  if (expected === undefined) return;
  if ((await draftVersion(tx, table, id)) !== expected) throw error(DRAFT_CHANGED);
}
