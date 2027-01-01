import { GEFILTERTER_EXPORT } from "@haben/import";
import { max, sql } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { schema } from "../../db/index.ts";

/*
 * Welche Tage ein Import wirklich enthält, als SQL über `bank_imports`: für die Frage vor einer Zahlungserinnerung, wie aktuell das
 * Konto ist (mahn-bankstand.ts, #4064), und für den Kontostand nach dem letzten Endsaldo der Bank (letzter-bankstand.ts, #4343).
 */

// Eigener Baustein: Direkt in der Spaltenliste einer Abfrage ohne Join schreibt drizzle nur "id", das träfe hier t.id
const letzterUmsatz = sql`(select max(t.booking_date) from bank_transactions t where t.import_id = ${schema.bankImports.id})`;

/** Ende des Zeitraums oder der letzte Umsatz */
const zeitraumEnde = sql`coalesce(${schema.bankImports.periodTo}, ${letzterUmsatz})`;

/**
 * Bis wohin eine Quelle nach ihrer Lieferung vollständig ist, je Import; mit `left join` an `bank_imports` hängen. Einmal gruppiert
 * statt je Import gesucht: Eine Quelle, die stündlich liefert, hat nach einem Jahr Tausende Importe
 */
export const lieferungen = new QueryBuilder()
  .select({ importId: schema.importBatches.bankImportId, bis: max(schema.importBatches.checkpoint).as("lieferung_bis") })
  .from(schema.importBatches)
  .groupBy(schema.importBatches.bankImportId)
  .as("lieferungen");

/**
 * Bis wohin ein Import die Umsätze lückenlos kennt: bei einem Abruf in Teilen, bis wohin er vollständig ist (`lieferungen`), sonst
 * das Ende des Zeitraums oder der letzte Umsatz
 */
export const vollstaendigBis = sql`case when ${lieferungen.importId} is not null then ${lieferungen.bis} else ${zeitraumEnde} end`;

/** Weiter reicht kein Import: Dateien enthalten auch Vorgemerktes mit späterem Datum */
const importTag = sql`(${schema.bankImports.createdAt} at time zone 'Europe/Berlin')::date`;

/** `vollstaendigBis`, höchstens der Tag des Imports. least() übergeht null: Ohne `vollstaendigBis` bliebe der Tag des Imports */
export const abgedecktBis = sql<string>`least(${vollstaendigBis}, ${importTag})::text`;

/** Bis wohin ein Import reicht, gleich ob er bis dahin vollständig ist; höchstens der Tag des Imports */
export const reichtBis = sql<string>`least(${zeitraumEnde}, ${importTag})::text`;

/**
 * Tag, bis zu dem der Endsaldo eines Imports gilt: das Ende des Zeitraums, aber höchstens der Tag des Imports, denn manche Banken
 * schreiben den gewählten Zeitraum in die Datei, auch wenn er noch läuft. Enthält sie schon einen späteren Umsatz, etwa vom
 * Samstag mit dem Buchungstag Montag, gilt der Endsaldo bis zu ihm
 */
export const saldoBis = sql<string>`least(${schema.bankImports.periodTo}, greatest(${importTag}, ${letzterUmsatz}))::text`;

/** Ein gefilterter Export enthält nur die Treffer einer Suche, nennt aber den ganzen Zeitraum */
export const ungefiltert = sql<boolean>`${schema.bankImports.warnings}::text not like ${`%${GEFILTERTER_EXPORT}%`}`;
