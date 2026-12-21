import { germanDay } from "@haben/core";
import { and, between, eq, inArray, isNull, lt, or, isNotNull } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";

/**
 * Die Betriebe, die für ein Jahr eine Anlage EÜR haben (#484, Stufe 3-5), nach der Frist und der Übersicht gleich. Ein Betrieb zählt, wenn er
 * der Rückfall-Betrieb ist, bis zum Jahresende angelegt wurde, im Jahr Buchungszeilen mit einer KOST1 von ihm hat, ein IAB-Abzug oder eine
 * IAB-Hinzurechnung des Jahres (Abzug in den drei Jahren davor) zu ihm gehört, eine Anlage mit seiner KOST1 bis zum Jahresende angeschafft
 * ist (AfA, Privatnutzung) oder für das Jahr schon eine Abgabe oder ein Vermerk vorliegt. Ein später angelegter Betrieb ohne Werte im Jahr
 * öffnet ein erledigtes Jahr so nicht wieder. Pauschalen und Umsatzsteuer-Zahlungsanteile entstehen aus Buchungszeilen mit KOST1.
 */
export async function betriebeDesJahres(q: Db | Tx, year: number): Promise<Set<string>> {
  const bis = `${year + 1}-01-01`;
  const c = schema.costCenters;
  const kost1 = and(eq(c.dimension, "kost1"), isNotNull(c.betriebId));
  const s = schema.annualSubmissions;
  const [betriebe, buchungen, iab, anlagen, abgaben] = await Promise.all([
    q.select({ id: schema.betriebe.id, isFallback: schema.betriebe.isFallback, createdAt: schema.betriebe.createdAt }).from(schema.betriebe),
    q
      .selectDistinct({ id: c.betriebId })
      .from(schema.journalLines)
      .innerJoin(schema.journalEntries, eq(schema.journalEntries.id, schema.journalLines.entryId))
      .innerJoin(c, and(kost1, eq(c.code, schema.journalLines.kost1)))
      .where(between(schema.journalEntries.date, `${year}-01-01`, `${year}-12-31`)),
    q
      .selectDistinct({ id: schema.iabAbzuege.betriebId })
      .from(schema.iabAbzuege)
      .where(between(schema.iabAbzuege.jahr, year - 3, year)),
    q
      .selectDistinct({ id: c.betriebId })
      .from(schema.assets)
      .innerJoin(c, and(kost1, eq(c.id, schema.assets.kost1Id)))
      .where(lt(schema.assets.acquisitionDate, bis)),
    q
      .selectDistinct({ id: s.betriebId })
      .from(s)
      .where(and(eq(s.form, "euer"), eq(s.year, year), eq(s.ok, true), inArray(s.kind, ["send", "vermerk"]))),
  ]);
  const mitWerten = new Set([...buchungen, ...iab, ...anlagen, ...abgaben].flatMap((r) => (r.id ? [r.id] : [])));
  return new Set(betriebe.filter((b) => b.isFallback || germanDay(b.createdAt) < bis || mitWerten.has(b.id)).map((b) => b.id));
}

/*
 * Wann die Anlage EÜR eines Jahres abgegeben ist (#484, Stufe 3-5): gemeinsam mit einer Abgabe, je Betrieb erst mit der Abgabe jedes
 * Betriebs, der für das Jahr zählt (betriebeDesJahres). Übermittelt oder vermerkt zählt gleich; nur erfolgreiche Abgaben zählen.
 */
export async function euerAbgegebeneJahre(q: Db | Tx = db): Promise<Set<number>> {
  const s = schema.annualSubmissions;
  const abgaben = await q
    .selectDistinct({ year: s.year, betriebId: s.betriebId })
    .from(s)
    .where(and(eq(s.form, "euer"), eq(s.ok, true), inArray(s.kind, ["send", "vermerk"])));
  const je = new Map<number, Set<string | null>>();
  for (const { year, betriebId } of abgaben) je.set(year, (je.get(year) ?? new Set()).add(betriebId));
  const jahre = await Promise.all(
    [...je].map(async ([year, ids]) => (ids.has(null) || [...(await betriebeDesJahres(q, year))].every((id) => ids.has(id)) ? year : null)),
  );
  return new Set(jahre.filter((year) => year !== null));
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
