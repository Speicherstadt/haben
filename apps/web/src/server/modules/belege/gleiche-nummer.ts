import { and, desc, ne, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ustIdVergleichbar } from "@haben/core";
import { type Db, db, schema, type Tx } from "../../db/index.ts";
import { documentNotCancelled } from "../../db/document-cancelled.ts";
import { type Lieferant, lieferantGleichSql, type LieferantSql } from "./vorschlaege.ts";

/*
 * Hinweis auf eine mögliche Dublette (#1314, #1378): ein anderer, nicht stornierter Beleg desselben Lieferanten mit
 * derselben Rechnungsnummer. Eine Rechnungsnummer darf der Lieferant nur einmal vergeben (§ 14 Abs. 4 Satz 1 Nr. 4
 * UStG); eine doppelt erfasste Eingangsrechnung buchte die Ausgabe und die Vorsteuer doppelt. Nur ein Hinweis, keine
 * Sperre: Manche Lieferanten vergeben Nummern doppelt.
 */

/** Leerraum als Zeichenklasse, auch geschützte Leerzeichen */
const LEERRAUM = sql`'[[:space:]' || chr(160) || ']'`;

/** Rechnungsnummer zum Vergleich, für Spalte und Eingabe derselbe Ausdruck: ohne Groß-/Kleinschreibung und Leerzeichen */
const nummerZumVergleich = (wert: SQL | typeof schema.documents.invoiceNumber) => sql`lower(regexp_replace(${wert}, ${LEERRAUM}, '', 'g'))`;

export interface GleicheNummer {
  id: string;
  invoiceNumber: string;
  supplierName: string;
  documentDate: string | null;
  gross: number;
  gebucht: boolean;
}

/** Was verglichen wird: der gespeicherte Beleg oder, beim Tippen, die Eingaben im Formular */
export interface Pruefling extends Lieferant {
  id: string;
  invoiceNumber: string;
  gross: number;
  recurringDocumentId: string | null;
}

/** Der geprüfte Beleg in SQL: Eingaben als Parameter oder, für die Liste, die Spalten eines zweiten Belegs */
interface PrueflingSql extends LieferantSql {
  id: SQL;
  invoiceNumber: SQL;
  gross: SQL;
  recurringDocumentId: SQL;
}

/**
 * Die Regel, einmal für Belegseite und Belegliste: ein anderer Beleg desselben Lieferanten (lieferantGleichSql: Kontakt,
 * USt-IdNr. oder Name) mit derselben Rechnungsnummer. Nicht dazu zählen:
 * - stornierte Belege und ein Beleg ohne Nummer; ist der geprüfte Beleg selbst storniert, gibt es keinen Treffer: Er
 *   steht nicht mehr doppelt in den Büchern, auch wenn er neu erfasst ist;
 * - Belege derselben Vorlage: Ein Dauerbeleg trägt jeden Monat die Vertragsnummer als Rechnungsnummer;
 * - eine Gutschrift zu einer Rechnung mit derselben Nummer (anderes Vorzeichen des Betrags).
 */
const moeglicheDublette = (p: PrueflingSql) =>
  and(
    ne(schema.documents.id, p.id),
    sql`${nummerZumVergleich(schema.documents.invoiceNumber)} = ${nummerZumVergleich(p.invoiceNumber)}`,
    sql`${nummerZumVergleich(p.invoiceNumber)} <> ''`,
    lieferantGleichSql(p),
    documentNotCancelled(),
    sql`not exists (select 1 from ${schema.documentCancellations} where ${schema.documentCancellations.documentId} = ${p.id})`,
    sql`(${p.recurringDocumentId} is null or ${schema.documents.recurringDocumentId} is distinct from ${p.recurringDocumentId})`,
    sql`sign(${schema.documents.gross}) * sign(${p.gross}) >= 0`,
  );

/** Der jüngste Treffer zuerst */
const JUENGSTE_ZUERST = [desc(schema.documents.documentDate), desc(schema.documents.uploadedAt), desc(schema.documents.id)];

/** Mögliche Dubletten zu einem Beleg (moeglicheDublette), jüngste zuerst, höchstens fünf */
export async function belegeMitGleicherNummer(beleg: Pruefling, q: Db | Tx = db): Promise<GleicheNummer[]> {
  const pruefling: PrueflingSql = {
    id: sql`${beleg.id}::uuid`,
    invoiceNumber: sql`${beleg.invoiceNumber}::text`,
    name: sql`${beleg.supplierName.trim()}::text`,
    ustId: sql`${ustIdVergleichbar(beleg.supplierUstId)}::text`,
    contactId: sql`${beleg.supplierContactId}::uuid`,
    gross: sql`${beleg.gross}::bigint`,
    recurringDocumentId: sql`${beleg.recurringDocumentId}::uuid`,
  };
  const rows = await q
    .select({
      id: schema.documents.id,
      invoiceNumber: schema.documents.invoiceNumber,
      supplierName: schema.documents.supplierName,
      documentDate: schema.documents.documentDate,
      gross: schema.documents.gross,
      status: schema.documents.status,
    })
    .from(schema.documents)
    .where(moeglicheDublette(pruefling))
    .orderBy(...JUENGSTE_ZUERST)
    .limit(5);
  return rows.map(({ status, ...row }) => ({ ...row, gebucht: status === "gebucht" }));
}

/** Der jüngste Treffer zu einem Beleg der Liste und wie viele es sind */
export interface DubletteInListe extends Pick<GleicheNummer, "id" | "invoiceNumber" | "supplierName" | "documentDate"> {
  anzahl: number;
}

/**
 * Mögliche Dubletten zu den Zeilen der Belegliste (#1599), je Beleg mit Treffer ein Eintrag: eine Abfrage für alle, mit
 * der Regel der Belegseite. Die IDs gehen als ein Array hinein, nicht als Liste von Parametern.
 */
export async function moeglicheDubletten(ids: readonly string[]): Promise<Map<string, DubletteInListe>> {
  if (ids.length === 0) return new Map();
  const p = alias(schema.documents, "pruefling");
  const pruefling: PrueflingSql = {
    id: sql`${p.id}`,
    invoiceNumber: sql`${p.invoiceNumber}`,
    // Wie trim() und ustIdVergleichbar auf der Belegseite
    name: sql`regexp_replace(${p.supplierName}, '^' || ${LEERRAUM} || '+|' || ${LEERRAUM} || '+$', '', 'g')`,
    ustId: sql`upper(regexp_replace(${p.supplierUstId}, ${LEERRAUM}, '', 'g'))`,
    contactId: sql`${p.supplierContactId}`,
    gross: sql`${p.gross}`,
    recurringDocumentId: sql`${p.recurringDocumentId}`,
  };
  const rows = await db
    .selectDistinctOn([p.id], {
      zu: p.id,
      id: schema.documents.id,
      invoiceNumber: schema.documents.invoiceNumber,
      supplierName: schema.documents.supplierName,
      documentDate: schema.documents.documentDate,
      anzahl: sql<number>`count(*) over (partition by ${p.id})::int`,
    })
    .from(p)
    .innerJoin(schema.documents, moeglicheDublette(pruefling))
    .where(sql`${p.id} = any(${sql.param([...ids])}::uuid[])`)
    .orderBy(p.id, ...JUENGSTE_ZUERST);
  return new Map(rows.map(({ zu, ...dublette }) => [zu, dublette]));
}
