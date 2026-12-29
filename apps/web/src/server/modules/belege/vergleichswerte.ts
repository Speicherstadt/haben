import { UNSICHTBAR } from "@haben/core";
import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { klasseSql } from "./e-rechnung-referenzen.ts";

/*
 * Lieferant und Rechnungsnummer zum Vergleich zweier Belege, in SQL. Beide Seiten gehen durch dieselbe Funktion, Spalten
 * wie Eingaben: Eine E-Rechnung speichert die Werte, wie sie in der Datei stehen, etwa „DE 987 654 328“. So passt der eine
 * Beleg genau dann zum anderen, wenn der andere zu ihm passt.
 */

type Wert = SQL | AnyPgColumn;

/** So viele Zeichen nimmt das Formular höchstens an; eine E-Rechnung von außen bringt beliebig viele mit (#1599) */
const HOECHSTENS = 200;

const anfang = (wert: Wert, zeichen: number) => sql`left(${wert}, ${sql.raw(String(zeichen))})`;

/** Lieferant oder Nummer eines anderen Belegs zum Anzeigen: Ein übergroßer Wert stünde sonst an jeder Zeile der Liste */
export const zumAnzeigen = (wert: Wert): SQL => anfang(wert, HOECHSTENS);

/**
 * Der Wert zum Vergleich, mit `vereinheitlichen` ohne Leerzeichen und in einer Schreibweise. Für einen längeren hielte das die
 * Belegliste auf, er zählt nur genau gleich: als Prüfsumme statt gekürzt, damit gleiche Anfänge nicht reichen, mit einem
 * Leerzeichen davor, das kein vereinheitlichter Wert hat.
 */
const zumVergleich = (wert: Wert, vereinheitlichen: (kurz: SQL) => SQL): SQL => {
  const kurz = anfang(wert, HOECHSTENS + 1);
  return sql`case when length(${kurz}) > ${sql.raw(String(HOECHSTENS))} then ' ' || md5(${wert}) else ${vereinheitlichen(kurz)} end`;
};

/** Dieselben Zeichen wie `\s` in JavaScript (trim, ustIdVergleichbar), auch geschützte Leerzeichen aus PDF-Text */
const LEERRAUM = " \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";

/** Unsichtbare Zeichen aus PDF oder E-Rechnung: Mit ihnen sähe eine zweite Rechnung gleich aus und gälte als andere */
const sichtbar = (wert: SQL) => sql`regexp_replace(${wert}, ${klasseSql(UNSICHTBAR)}, '', 'g')`;

const ohneLeerraum = (wert: SQL) => sql`regexp_replace(${sichtbar(wert)}, ${sql.raw(`'[${LEERRAUM}]'`)}, '', 'g')`;

/** Rechnungsnummer ohne Groß-/Kleinschreibung, Leerzeichen und unsichtbare Zeichen */
export const nummerZumVergleich = (wert: Wert): SQL => zumVergleich(wert, (kurz) => sql`lower(${ohneLeerraum(kurz)})`);

/**
 * Die Merkmale eines Lieferanten zum Vergleich, dieselben wie bei lieferantGruppen in packages/core/src/lieferant.ts:
 * Kontakt, USt-IdNr. wie ustIdVergleichbar, Name ohne Groß-/Kleinschreibung und Leerzeichen am Rand
 */
const MERKMALE = ["kontakt", "ustId", "name"] as const;
export type LieferantZumVergleich = Record<(typeof MERKMALE)[number], SQL>;

export const lieferantZumVergleich = (l: Record<"supplierContactId" | "supplierUstId" | "supplierName", Wert>): LieferantZumVergleich => ({
  kontakt: sql`coalesce(${l.supplierContactId}::text, '')`,
  ustId: zumVergleich(l.supplierUstId, (kurz) => sql`upper(${ohneLeerraum(kurz)})`),
  name: zumVergleich(l.supplierName, (kurz) => sql`lower(btrim(${sichtbar(kurz)}, ${sql.raw(`'${LEERRAUM}'`)}))`),
});

/** Derselbe Lieferant: ein Merkmal ist gleich; ein leeres passt zu keinem */
export const lieferantGleich = (a: LieferantZumVergleich, b: LieferantZumVergleich): SQL =>
  sql`(${sql.join(
    MERKMALE.map((m) => sql`(${a[m]} <> '' and ${a[m]} = ${b[m]})`),
    sql` or `,
  )})`;

/** Dieselbe Regel als Zeilen (art, wert), eine je Merkmal: Zwei Lieferanten sind gleich, wenn sie eine Zeile gemeinsam haben */
export const lieferantMerkmale = (l: LieferantZumVergleich): SQL =>
  sql`(select art, wert from (values ${sql.join(
    MERKMALE.map((m) => sql`(${sql.raw(`'${m}'`)}, ${l[m]})`),
    sql`, `,
  )}) alle (art, wert) where wert <> '')`;
