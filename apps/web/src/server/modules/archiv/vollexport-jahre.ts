import { kalenderjahr } from "@haben/core";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { exportYears } from "./export.ts";

/**
 * Wie die Auswahl beim Download, dazu Jahre, in denen es nur festgeschriebene Angebote oder Einträge im
 * Änderungsprotokoll gibt: Wer danach die Instanz löscht, hat sonst nicht alles.
 */
export async function jahreMitDaten(now: Date): Promise<number[]> {
  const tage = await db.execute<{ tag: string }>(sql`
    select issue_date::text as tag from quotes where status = 'final'
    union select (at at time zone 'Europe/Berlin')::date::text from audit_log`);
  return [...(await exportYears(now)), ...tage.map(({ tag }) => kalenderjahr(tag))];
}
