import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

/*
 * Lieferant und Rechnungsnummer zum Vergleich zweier Belege, in SQL. Beide Seiten gehen durch dieselbe Funktion, Spalten
 * wie Eingaben: Eine E-Rechnung speichert die Werte, wie sie in der Datei stehen, etwa „DE 987 654 328“. So passt der eine
 * Beleg genau dann zum anderen, wenn der andere zu ihm passt.
 */

type Wert = SQL | AnyPgColumn;

/**
 * Längere Werte sind kein Merkmal. Das Formular nimmt höchstens 200 Zeichen an, eine E-Rechnung von außen beliebig viele;
 * sie alle zu putzen hielte die Belegliste auf (#1599). Nicht gekürzt, sondern übergangen, damit zwei lange Werte mit
 * gleichem Anfang nicht als gleich gelten.
 */
const HOECHSTENS = 200;

/** Der Wert, leer wenn er zu lang ist; `left` liest auch von einem sehr langen nur den Anfang */
const begrenzt = (wert: Wert) => {
  const anfang = sql`left(${wert}, ${sql.raw(String(HOECHSTENS + 1))})`;
  return sql`case when length(${anfang}) > ${sql.raw(String(HOECHSTENS))} then '' else ${anfang} end`;
};

/** Dieselben Zeichen wie `\s` in JavaScript (trim, ustIdVergleichbar), auch geschützte Leerzeichen aus PDF-Text */
const LEERRAUM = " \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";

const ohneLeerraum = (wert: Wert) => sql`regexp_replace(${begrenzt(wert)}, ${sql.raw(`'[${LEERRAUM}]'`)}, '', 'g')`;

/** Rechnungsnummer ohne Groß-/Kleinschreibung und Leerzeichen */
export const nummerZumVergleich = (wert: Wert): SQL => sql`lower(${ohneLeerraum(wert)})`;

/** Ein Lieferant zum Vergleich: USt-IdNr. wie ustIdVergleichbar, Name ohne Groß-/Kleinschreibung und Leerzeichen am Rand */
export interface LieferantZumVergleich {
  contactId: SQL;
  ustId: SQL;
  name: SQL;
}

export const lieferantZumVergleich = (l: Record<"supplierContactId" | "supplierUstId" | "supplierName", Wert>): LieferantZumVergleich => ({
  contactId: sql`${l.supplierContactId}`,
  ustId: sql`upper(${ohneLeerraum(l.supplierUstId)})`,
  name: sql`lower(btrim(${begrenzt(l.supplierName)}, ${sql.raw(`'${LEERRAUM}'`)}))`,
});

/**
 * Derselbe Lieferant: derselbe Kontakt, dieselbe USt-IdNr. oder derselbe Name, dieselben Merkmale wie lieferantGruppen in
 * packages/core/src/lieferant.ts; ein leeres Merkmal passt zu keinem
 */
export const lieferantGleich = (a: LieferantZumVergleich, b: LieferantZumVergleich): SQL =>
  sql`(${a.contactId} = ${b.contactId} or (${a.ustId} <> '' and ${a.ustId} = ${b.ustId}) or (${a.name} <> '' and ${a.name} = ${b.name}))`;
