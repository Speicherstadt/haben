import { GEFILTERTER_EXPORT } from "@haben/import";
import { sql } from "drizzle-orm";
import { schema } from "../../db/index.ts";

/*
 * Welche Tage ein Import wirklich enthält, als SQL über `bank_imports`: für die Frage vor einer Zahlungserinnerung, wie aktuell das
 * Konto ist (mahn-bankstand.ts, #4064), und für den Kontostand nach dem letzten Endsaldo der Bank (letzter-bankstand.ts, #4343).
 */

/** Ende des Zeitraums oder der letzte Umsatz */
const zeitraumEnde = sql`coalesce(${schema.bankImports.periodTo}, (select max(t.booking_date) from bank_transactions t where t.import_id = ${schema.bankImports.id}))`;

/**
 * Bis wohin ein Import die Umsätze lückenlos kennt: bei einem Abruf in Teilen, bis wohin er vollständig ist (`checkpoint`), sonst das
 * Ende des Zeitraums oder der letzte Umsatz
 */
export const vollstaendigBis = sql`case when exists (select 1 from import_batches b where b.bank_import_id = ${schema.bankImports.id})
  then (select max(b.checkpoint) from import_batches b where b.bank_import_id = ${schema.bankImports.id})
  else ${zeitraumEnde}
end`;

/** Weiter reicht kein Import: Dateien enthalten auch Vorgemerktes mit späterem Datum */
const importTag = sql`(${schema.bankImports.createdAt} at time zone 'Europe/Berlin')::date`;

/** `vollstaendigBis`, höchstens der Tag des Imports. least() übergeht null: Ohne `vollstaendigBis` bliebe der Tag des Imports */
export const abgedecktBis = sql<string>`least(${vollstaendigBis}, ${importTag})::text`;

/** Bis wohin ein Import reicht, gleich ob er bis dahin vollständig ist; höchstens der Tag des Imports */
export const reichtBis = sql<string>`least(${zeitraumEnde}, ${importTag})::text`;

/** Ein gefilterter Export enthält nur die Treffer einer Suche, nennt aber den ganzen Zeitraum */
export const ungefiltert = sql<boolean>`${schema.bankImports.warnings}::text not like ${`%${GEFILTERTER_EXPORT}%`}`;
