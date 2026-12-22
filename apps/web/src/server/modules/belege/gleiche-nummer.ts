import { and, desc, type SQL, sql } from "drizzle-orm";
import { type Db, db, schema, type Tx } from "../../db/index.ts";
import { documentNotCancelled } from "../../db/document-cancelled.ts";
import { lieferantGleich, lieferantZumVergleich, type LieferantZumVergleich, nummerZumVergleich } from "./vergleichswerte.ts";
import { eingabeZumVergleich, type Lieferant } from "./vorschlaege.ts";

/*
 * Hinweis auf eine mögliche Dublette (#1314, #1378): ein anderer, nicht stornierter Beleg desselben Lieferanten mit
 * derselben Rechnungsnummer. Eine Rechnungsnummer darf der Lieferant nur einmal vergeben (§ 14 Abs. 4 Satz 1 Nr. 4
 * UStG); eine doppelt erfasste Eingangsrechnung buchte die Ausgabe und die Vorsteuer doppelt. Nur ein Hinweis, keine
 * Sperre: Manche Lieferanten vergeben Nummern doppelt.
 */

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

/** Ein Beleg zum Vergleich, Lieferant und Nummer geputzt (vergleichswerte.ts) */
interface BelegZumVergleich extends LieferantZumVergleich {
  id: SQL;
  nummer: SQL;
  gross: SQL;
  recurringDocumentId: SQL;
}

/** Die Spalten der Belege zum Vergleich */
const BELEGE: BelegZumVergleich = {
  ...lieferantZumVergleich(schema.documents),
  id: sql`${schema.documents.id}`,
  nummer: nummerZumVergleich(schema.documents.invoiceNumber),
  gross: sql`${schema.documents.gross}`,
  recurringDocumentId: sql`${schema.documents.recurringDocumentId}`,
};

/**
 * Die Regel, einmal für Belegseite, REST-API und Belegliste: zwei Belege desselben Lieferanten (Kontakt, USt-IdNr. oder
 * Name) mit derselben Rechnungsnummer. Sie gilt in beide Richtungen. Nicht dazu zählen:
 * - ein Beleg ohne Nummer;
 * - Belege derselben Vorlage: Ein Dauerbeleg trägt jeden Monat die Vertragsnummer als Rechnungsnummer;
 * - eine Gutschrift zu einer Rechnung mit derselben Nummer (anderes Vorzeichen des Betrags).
 *
 * Stornierte Belege lassen die Abfragen auf beiden Seiten weg: Sie stehen nicht mehr doppelt in den Büchern, auch wenn sie
 * neu erfasst sind.
 */
const moeglicheDublette = (a: BelegZumVergleich, b: BelegZumVergleich) =>
  and(
    sql`${a.id} <> ${b.id}`,
    sql`${a.nummer} = ${b.nummer}`,
    sql`${a.nummer} <> ''`,
    lieferantGleich(a, b),
    sql`(${a.recurringDocumentId} is null or ${a.recurringDocumentId} is distinct from ${b.recurringDocumentId})`,
    sql`sign(${a.gross}) * sign(${b.gross}) >= 0`,
  );

/** Der jüngste Treffer zuerst, einer ohne Belegdatum zuletzt */
const JUENGSTE_ZUERST = [sql`${schema.documents.documentDate} desc nulls last`, desc(schema.documents.uploadedAt), desc(schema.documents.id)];

/** Mögliche Dubletten zu einem Beleg (moeglicheDublette), jüngste zuerst, höchstens fünf */
export async function belegeMitGleicherNummer(beleg: Pruefling, q: Db | Tx = db): Promise<GleicheNummer[]> {
  const pruefling: BelegZumVergleich = {
    ...eingabeZumVergleich(beleg),
    id: sql`${beleg.id}::uuid`,
    nummer: nummerZumVergleich(sql`${beleg.invoiceNumber}::text`),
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
    .where(
      and(
        moeglicheDublette(pruefling, BELEGE),
        documentNotCancelled(),
        sql`not exists (select 1 from ${schema.documentCancellations} where ${schema.documentCancellations.documentId} = ${beleg.id})`,
      ),
    )
    .orderBy(...JUENGSTE_ZUERST)
    .limit(5);
  return rows.map(({ status, ...row }) => ({ ...row, gebucht: status === "gebucht" }));
}

/** Der jüngste Treffer zu einem Beleg der Liste und wie viele es sind */
export type DubletteInListe = Pick<GleicheNummer, "id" | "invoiceNumber" | "supplierName" | "documentDate"> & {
  anzahl: number;
};

/** Eine Zeile aus `belege` in moeglicheDubletten */
const ausBelege = (alias: "p" | "b"): BelegZumVergleich => {
  const spalte = (name: string) => sql.raw(`${alias}.${name}`);
  return {
    id: spalte("id"),
    nummer: spalte("nummer"),
    contactId: spalte("contact_id"),
    ustId: spalte("ust_id"),
    name: spalte("name"),
    gross: spalte("gross"),
    recurringDocumentId: spalte("recurring_document_id"),
  };
};

/**
 * Mögliche Dubletten zu den Zeilen der Belegliste (#1599), je Beleg mit Treffer ein Eintrag: eine Abfrage für alle, mit
 * der Regel der Belegseite. Die IDs gehen als ein Array hinein, nicht als Liste von Parametern. `materialized` putzt jeden
 * Beleg einmal statt je Paar: Mit tausend Belegen derselben Nummer dauerte die Liste sonst über eine halbe Minute.
 */
export async function moeglicheDubletten(ids: readonly string[]): Promise<Map<string, DubletteInListe>> {
  if (ids.length === 0) return new Map();
  const rows = await db.execute<{ zu: string } & DubletteInListe>(sql`
    with belege as materialized (
      select ${BELEGE.id} as id, ${BELEGE.nummer} as nummer, ${BELEGE.contactId} as contact_id, ${BELEGE.ustId} as ust_id, ${BELEGE.name} as name,
             ${BELEGE.gross} as gross, ${BELEGE.recurringDocumentId} as recurring_document_id
        from ${schema.documents} where ${documentNotCancelled()}
    )
    select distinct on (p.id) p.id as zu, ${schema.documents.id} as id, ${schema.documents.invoiceNumber} as "invoiceNumber",
           ${schema.documents.supplierName} as "supplierName", ${schema.documents.documentDate} as "documentDate",
           count(*) over (partition by p.id)::int as anzahl
      from belege p
      join belege b on ${moeglicheDublette(ausBelege("p"), ausBelege("b"))}
      join ${schema.documents} on ${schema.documents.id} = b.id
     where p.id = any(${sql.param([...ids])}::uuid[])
     order by p.id, ${sql.join(JUENGSTE_ZUERST, sql`, `)}`);
  return new Map(rows.map(({ zu, ...dublette }) => [zu, dublette]));
}
