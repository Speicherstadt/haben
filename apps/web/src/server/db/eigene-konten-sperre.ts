import { asc, inArray } from "drizzle-orm";
import { schema, type Tx } from "./index.ts";

/**
 * Sperrt die eigenen Konten der Positionen, wie es ihr Fremdschlüssel ohnehin tut, und zwar vor dem ersten Eintrag ins
 * Audit-Log der Transaktion: Ab dem hält sie die Hash-Kette. Wer gleichzeitig ein Konto umbenennt, hält dessen Zeile und
 * wartet auf die Kette; sperrte erst danach der Fremdschlüssel, wäre das ein Deadlock (#1978).
 */
export async function sperreEigeneKonten(tx: Tx, positionen: readonly { ownAccountId?: string | null }[]): Promise<void> {
  const konten = [...new Set(positionen.flatMap((p) => (p.ownAccountId ? [p.ownAccountId] : [])))];
  if (konten.length > 0)
    await tx
      .select({ id: schema.ownAccounts.id })
      .from(schema.ownAccounts)
      .where(inArray(schema.ownAccounts.id, konten))
      .orderBy(asc(schema.ownAccounts.id))
      .for("key share");
}
