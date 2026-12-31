import { UNSICHTBAR } from "@haben/core";
import { sql, type SQLWrapper } from "drizzle-orm";

export type Bereiche = readonly (readonly [von: number, bis: number])[];

/** Zeichenklasse für PostgreSQL, z. B. `[\U00000001-\U0000001f]` */
export const klasseSql = (bereiche: Bereiche) => {
  const zeichen = (code: number) => `\\U${code.toString(16).padStart(8, "0")}`;
  return sql.raw(`'[${bereiche.map(([von, bis]) => `${zeichen(von)}-${zeichen(bis)}`).join("")}]+'`);
};

/** `ohneUnsichtbares` aus core in SQL, für Werte, die in der Datenbank noch unsichtbare Zeichen tragen können */
export const ohneUnsichtbaresSql = (wert: SQLWrapper) => sql<string>`regexp_replace(${wert}, ${klasseSql(UNSICHTBAR)}, '', 'g')`;

/** Dieselben Zeichen wie `\s` in JavaScript (trim, ustIdVergleichbar), auch geschützte Leerzeichen aus PDF-Text */
export const LEERRAUM = " \t\n\v\f\r\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
