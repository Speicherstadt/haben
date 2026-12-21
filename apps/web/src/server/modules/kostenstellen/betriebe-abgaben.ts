import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";

/*
 * Wann die Anlage EÜR eines Jahres abgegeben ist (#484, Stufe 3-5): gemeinsam mit einer Abgabe, je Betrieb erst mit der Abgabe jedes
 * Betriebs. Übermittelt oder vermerkt zählt gleich; nur erfolgreiche Abgaben zählen. Ein Betrieb, der erst nach dem Jahr angelegt wurde,
 * hat für das Jahr keine Anlage EÜR zu erwarten, wird aber nicht ausgenommen: Haben kennt keinen Tag, ab dem er zum Jahr gehört.
 */
export async function euerAbgegebeneJahre(q: Db | Tx = db): Promise<Set<number>> {
  const s = schema.annualSubmissions;
  const abgaben = await q
    .selectDistinct({ year: s.year, betriebId: s.betriebId })
    .from(s)
    .where(and(eq(s.form, "euer"), eq(s.ok, true), inArray(s.kind, ["send", "vermerk"])));
  const betriebe = (await q.select({ id: schema.betriebe.id }).from(schema.betriebe)).map((b) => b.id);
  const je = new Map<number, Set<string | null>>();
  for (const { year, betriebId } of abgaben) je.set(year, (je.get(year) ?? new Set()).add(betriebId));
  return new Set([...je].filter(([, ids]) => ids.has(null) || betriebe.every((id) => ids.has(id))).map(([year]) => year));
}

/** Ob die Anlage EÜR des Jahres gemeinsam oder für einen der Betriebe `betriebIds` (null zählt nicht) abgegeben ist */
export async function euerAbgegeben(q: Db | Tx, year: number, betriebIds: readonly (string | null)[]): Promise<boolean> {
  const s = schema.annualSubmissions;
  const ids = [...new Set(betriebIds)].filter((id): id is string => id !== null);
  const [abgabe] = await q
    .select({ id: s.id })
    .from(s)
    .where(
      and(
        eq(s.form, "euer"),
        eq(s.year, year),
        eq(s.ok, true),
        inArray(s.kind, ["send", "vermerk"]),
        ids.length > 0 ? or(isNull(s.betriebId), inArray(s.betriebId, ids)) : isNull(s.betriebId),
      ),
    )
    .limit(1);
  return abgabe !== undefined;
}
