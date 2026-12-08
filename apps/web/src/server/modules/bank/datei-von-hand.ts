import { addDays } from "@haben/core";
import type { ParsedStatement } from "@haben/import";
import { eq, max } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";

/*
 * Wechsel von Umsätzen von Hand zur Datei (#1867): Ein Konto bekommt Umsätze aus einer Quelle. Bis zum letzten von Hand
 * eingetragenen Tag gelten die Einträge; eine Datei übernimmt nur Umsätze danach, sonst stünde dieselbe Zahlung doppelt da.
 */

export type VonHandAusgelassen = { anzahl: number; von: string; bis: string; letzterEintrag: string };

/** Letzter Buchungstag eines von Hand eingetragenen Umsatzes; null, wenn das Konto keinen hat */
export async function letzterEintragVonHand(tx: Tx, kontoId: string): Promise<string | null> {
  const [row] = await tx
    .select({ tag: max(schema.bankTransactions.bookingDate) })
    .from(schema.bankTransactions)
    .innerJoin(schema.bankManualEntries, eq(schema.bankManualEntries.transactionId, schema.bankTransactions.id))
    .where(eq(schema.bankTransactions.bankAccountId, kontoId));
  return row?.tag ?? null;
}

/** Der Teil der Datei nach dem letzten Eintrag; null, wenn die Datei ganz danach liegt */
export function dateiNachVonHand(original: ParsedStatement, letzterEintrag: string) {
  const ausgelassen = original.transactions.filter((row) => row.bookingDate <= letzterEintrag).map((row) => row.bookingDate);
  if (!ausgelassen.length) return null;
  const tage = ausgelassen.sort();
  const transactions = original.transactions.filter((row) => row.bookingDate > letzterEintrag);
  const beginnDanach = !original.periodFrom || original.periodFrom > letzterEintrag;
  const statement: ParsedStatement = {
    ...original,
    transactions,
    periodFrom: beginnDanach ? original.periodFrom : addDays(letzterEintrag, 1),
    // Der Anfangssaldo gilt für den Anfang der Datei, nicht für den Tag nach dem letzten Eintrag
    openingBalance: beginnDanach ? original.openingBalance : undefined,
  };
  return { statement, vonHandAusgelassen: { anzahl: tage.length, von: tage[0]!, bis: tage.at(-1)!, letzterEintrag } satisfies VonHandAusgelassen };
}
