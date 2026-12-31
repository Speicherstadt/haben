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
