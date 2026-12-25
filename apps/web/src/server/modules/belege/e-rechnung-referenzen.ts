import type { IncomingInvoice } from "@haben/dokumente";
import { eq, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/*
 * Bestellnummer (BT-13) und Lieferscheinnummer (BT-16) einer eingegangenen E-Rechnung (#3498). Sie haben keine eigene
 * Spalte: Gelesen werden sie aus `documents.extraction`, wo die E-Rechnung steht, wie sie ausgelesen wurde (wie die IBAN
 * in bank/document-payees.ts). Belege aus der KI-Auslesung und von Hand erfasste haben deshalb keine.
 */

/**
 * Längste Nummer, die Haben ausgibt und nach der sich filtern lässt. EN 16931 kennt keine Höchstlänge; 100 Zeichen wie bei
 * den eigenen Rechnungen (rechnungen/order-references.ts)
 */
export const RECHNUNGSREFERENZ_LAENGE = 100;

type Referenz = Extract<keyof IncomingInvoice, "buyerOrderReference" | "despatchAdviceReference">;
export type RechnungsReferenzen = Record<Referenz, string>;

/**
 * Die eine Regel für Einzelansicht und Filter, damit der Filter findet, was der Beleg nennt; leer = keine. Der Wert kommt aus
 * der Datei eines Dritten: Es zählen die ersten 100 Zeichen, und Steuerzeichen, die der Filter ablehnt, werden zum Leerzeichen
 */
export const rechnungsReferenzSql = (feld: Referenz) => {
  const d = schema.documents;
  const anfang = sql`left(${d.extraction} ->> ${sql.raw(`'${feld}'`)}, ${sql.raw(String(RECHNUNGSREFERENZ_LAENGE))})`;
  return sql<string>`case when ${d.extractedBy} in ('zugferd', 'xrechnung')
    then coalesce(btrim(regexp_replace(${anfang}, '[\\u0001-\\u001f\\u007f-\\u009f]+', ' ', 'g')), '') else '' end`;
};

/** Beide Nummern eines Belegs, für die Belegseite und die REST-API */
export async function rechnungsReferenzen(id: string): Promise<RechnungsReferenzen> {
  const [zeile] = await db
    .select({
      buyerOrderReference: rechnungsReferenzSql("buyerOrderReference"),
      despatchAdviceReference: rechnungsReferenzSql("despatchAdviceReference"),
    })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return zeile ?? { buyerOrderReference: "", despatchAdviceReference: "" };
}
