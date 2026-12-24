import { isDeepStrictEqual } from "node:util";
import { advanceBalanceDifference, type AdvanceBalanceChange } from "@haben/core";
import { and, asc, eq } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";

/**
 * Nimmt die Abgrenzungen eines Tages einzeln zurück, jede als Spiegelbild ihrer Buchung (#3977). Zusammengelegt können Rechnung
 * und Korrektur verschiedene Kostenstellen auf beiden Seiten tragen, was nicht in DATEV-Sätze passt; jede für sich hat die
 * Prüfung beim Buchen bestanden, und auch ihre DATEV-Sätze gleichen sich so aus.
 * Leer, wenn `ruecknahme` nicht genau alles aufhebt, was an dem Tag gebucht ist, etwa bei einer neuen Korrektur.
 */
export async function abgrenzungenEinzeln(tx: Tx, invoiceId: string, ruecknahme: AdvanceBalanceChange, description: string): Promise<AdvanceBalanceChange[]> {
  const { journalEntries: entry, journalLines: line } = schema;
  const { date } = ruecknahme;
  const zeilen = await tx
    .select({ entryId: entry.id, account: line.account, debit: line.debit, credit: line.credit, kost1: line.kost1, kost2: line.kost2 })
    .from(line)
    .innerJoin(entry, eq(entry.id, line.entryId))
    .where(and(eq(entry.sourceType, "invoice"), eq(entry.sourceId, invoiceId), eq(entry.date, date), eq(entry.description, description)))
    .orderBy(asc(entry.createdAt), asc(entry.id));
  const einzeln = [...new Set(zeilen.map(({ entryId }) => entryId))].flatMap((id) => {
    const lines = zeilen.filter(({ entryId }) => entryId === id).map(({ entryId: _, ...zeile }) => ({ ...zeile, taxCode: null }));
    return advanceBalanceDifference([{ date, lines }], []);
  });
  return isDeepStrictEqual(advanceBalanceDifference([], einzeln), [ruecknahme]) ? einzeln : [];
}
