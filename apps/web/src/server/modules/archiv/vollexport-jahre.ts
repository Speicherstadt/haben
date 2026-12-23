import { kalenderjahr } from "@haben/core";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { today } from "../../today.ts";
import { exportYears } from "./export.ts";
import { assetsOfYear, vehiclesOfYear } from "./export-bookings.ts";

/** Kalenderjahre von `von` bis `bis`, beide eingeschlossen */
const jahreVonBis = (von: number, bis: number): number[] => Array.from({ length: Math.max(0, bis - von + 1) }, (_, i) => von + i);

/**
 * Alle Jahre, in deren Archiv etwas steht: Wer danach die Instanz löscht, soll nichts verlieren. Zur Auswahl beim Download
 * (exportYears) kommt, was das Archiv nach einem eigenen Datum einordnet, das dort nicht zählt. vollexport-jahre.test.ts
 * vergleicht die Tabellen hier mit denen, die das Archiv liest.
 */
export async function jahreMitDaten(now: Date): Promise<number[]> {
  const zeitraeume = await db.execute<{ von: string; bis: string }>(sql`
    select tag::text as von, tag::text as bis from (
      select issue_date as tag from quotes where status = 'final'
      union select date from legacy_dunnings
      union select date from legacy_voucher_payments
      union select date from pauschalen
      union select date from cash_entries
      union select date from write_offs
      union select date from document_settlements
      union select date from invoice_settlements
      union select (anfrage_zeitpunkt at time zone 'Europe/Berlin')::date from ustid_bestaetigungen
      union select (at at time zone 'Europe/Berlin')::date from audit_log
    ) tage
    -- Ein Kontoauszug steht in jedem Jahr seines Zeitraums in bank/importe.csv, auch ohne Umsatz
    union select period_from::text, period_to::text from bank_imports
      where period_from is not null and period_to is not null
        and bank_account_id not in (select id from bank_accounts where excluded_at is not null)`);
  const jahre = zeitraeume.flatMap(({ von, bis }) => jahreVonBis(kalenderjahr(von), kalenderjahr(bis)));
  return [...(await exportYears(now)), ...jahre, ...(await jahreMitAnlagen(kalenderjahr(today(now))))];
}

/**
 * Jahre bis `bisJahr` mit Zeilen im Anlagenverzeichnis oder bei den geleasten Fahrzeugen, auch ohne gebuchte AfA. Ob ein Jahr
 * Zeilen hat, folgt aus dem Abschreibungsplan, deshalb fragt die Suche dieselben Funktionen wie das Archiv.
 */
async function jahreMitAnlagen(bisJahr: number): Promise<number[]> {
  const [erster] = await db.execute<{ tag: string | null }>(sql`
    select least((select min(acquisition_date) from assets), (select min(lease_start) from leased_vehicles))::text as tag`);
  if (!erster?.tag) return [];
  const jahre: number[] = [];
  for (const jahr of jahreVonBis(kalenderjahr(erster.tag), bisJahr)) {
    if ((await assetsOfYear(jahr)).length > 0 || (await vehiclesOfYear(jahr)).length > 0) jahre.push(jahr);
  }
  return jahre;
}
