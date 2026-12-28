import type { AnlagenBuchung } from "@haben/core";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.ts";

/**
 * Übernommene und von Hand erfasste Buchungen auf Konten der Klasse 0 (Anlagevermögen im SKR03 und SKR04), je mit allen
 * Zeilen. Was Haben aus Belegen und Anlagen bucht, steht im Anlagenverzeichnis.
 */
export async function importierteAnlagenbuchungen(): Promise<AnlagenBuchung[]> {
  return db.execute<{ date: string; lines: AnlagenBuchung["lines"] }>(sql`
    select e.date::text as date,
           json_agg(json_build_object('account', l.account, 'debit', l.debit, 'credit', l.credit)) as lines
    from journal_entries e join journal_lines l on l.entry_id = e.id
    where e.source_type in ('import', 'manuell')
      and exists (select 1 from journal_lines a where a.entry_id = e.id and a.account like '0%')
    group by e.id, e.date
    order by e.date, e.id`);
}
