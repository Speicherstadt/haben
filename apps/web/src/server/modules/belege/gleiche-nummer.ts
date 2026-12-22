import { and, type SQL, sql } from "drizzle-orm";
import { DUBLETTEN_GEZAEHLT, GLEICHE_NUMMER_HOECHSTENS } from "../../../lib/belegliste.ts";
import { type Db, db, schema, type Tx } from "../../db/index.ts";
import { documentNotCancelled } from "../../db/document-cancelled.ts";
import { lieferantGleich, lieferantMerkmale, lieferantZumVergleich, nummerZumVergleich, zumAnzeigen } from "./vergleichswerte.ts";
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

/*
 * Die Regel, einmal für Belegseite, REST-API und Belegliste: zwei Belege desselben Lieferanten (Kontakt, USt-IdNr. oder
 * Name, vergleichswerte.ts) mit derselben Rechnungsnummer. Sie gilt in beide Richtungen. Nicht dazu zählen:
 * - ein Beleg ohne Nummer;
 * - Belege derselben Vorlage: Ein Dauerbeleg trägt jeden Monat die Vertragsnummer als Rechnungsnummer;
 * - eine Gutschrift zu einer Rechnung mit derselben Nummer (anderes Vorzeichen des Betrags).
 *
 * Stornierte Belege lassen die Abfragen auf beiden Seiten weg: Sie stehen nicht mehr doppelt in den Büchern, auch wenn sie
 * neu erfasst sind.
 */

/** Was außer Lieferant und Nummer zählt */
interface Umstaende {
  id: SQL;
  vorlage: SQL;
  vorzeichen: SQL;
}

const umstaende = (id: SQL, recurringDocumentId: SQL, gross: SQL): Umstaende => ({ id, vorlage: recurringDocumentId, vorzeichen: sql`sign(${gross})` });

/** Keine Ausnahme von der Regel: ein anderer Beleg, nicht aus derselben Vorlage, keine Gutschrift zur Rechnung */
const keineAusnahme = (a: Umstaende, b: Umstaende) =>
  sql`${a.id} <> ${b.id} and (${a.vorlage} is null or ${a.vorlage} is distinct from ${b.vorlage}) and ${a.vorzeichen} * ${b.vorzeichen} >= 0`;

const BELEG = umstaende(sql`${schema.documents.id}`, sql`${schema.documents.recurringDocumentId}`, sql`${schema.documents.gross}`);
const NUMMER = nummerZumVergleich(schema.documents.invoiceNumber);
const LIEFERANT = lieferantZumVergleich(schema.documents);

/** Der jüngste Treffer zuerst, einer ohne Belegdatum zuletzt */
const juengsteZuerst = (documentDate: SQL, uploadedAt: SQL, id: SQL) => sql`${documentDate} desc nulls last, ${uploadedAt} desc, ${id} desc`;

/** Mögliche Dubletten zu einem Beleg, jüngste zuerst, höchstens GLEICHE_NUMMER_HOECHSTENS */
export async function belegeMitGleicherNummer(beleg: Pruefling, q: Db | Tx = db): Promise<GleicheNummer[]> {
  const nummer = nummerZumVergleich(sql`${beleg.invoiceNumber}::text`);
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
        sql`${NUMMER} = ${nummer} and ${nummer} <> ''`,
        lieferantGleich(LIEFERANT, eingabeZumVergleich(beleg)),
        keineAusnahme(umstaende(sql`${beleg.id}::uuid`, sql`${beleg.recurringDocumentId}::uuid`, sql`${beleg.gross}::bigint`), BELEG),
        documentNotCancelled(),
        sql`not exists (select 1 from ${schema.documentCancellations} where ${schema.documentCancellations.documentId} = ${beleg.id})`,
      ),
    )
    .orderBy(juengsteZuerst(sql`${schema.documents.documentDate}`, sql`${schema.documents.uploadedAt}`, sql`${schema.documents.id}`))
    .limit(GLEICHE_NUMMER_HOECHSTENS);
  return rows.map(({ status, ...row }) => ({ ...row, gebucht: status === "gebucht" }));
}

/** Der jüngste Treffer zu einem Beleg der Liste und wie viele es sind, höchstens DUBLETTEN_GEZAEHLT + 1 */
export type DubletteInListe = Pick<GleicheNummer, "id" | "invoiceNumber" | "supplierName" | "documentDate"> & {
  anzahl: number;
};

/** Die Spalten einer Zeile aus `merkmale` in moeglicheDubletten */
const zeile = (alias: "p" | "b"): Umstaende => ({
  id: sql.raw(`${alias}.id`),
  vorlage: sql.raw(`${alias}.vorlage`),
  vorzeichen: sql.raw(`${alias}.vorzeichen`),
});

/**
 * Mögliche Dubletten zu den Zeilen der Belegliste (#1599), je Beleg mit Treffer ein Eintrag: eine Abfrage für alle, mit
 * der Regel der Belegseite. Die IDs gehen als ein Array hinein, nicht als Liste von Parametern.
 *
 * Der Aufwand wächst mit der Zahl der Belege, nicht der Paare, auch wenn Tausende dieselbe Nummer tragen:
 * - `merkmale` bildet die Vergleichswerte (vergleichswerte.ts) einmal je Beleg mit einer der gezeigten Nummern, eine Zeile je
 *   Merkmal des Lieferanten, damit gleiche Werte zueinander finden;
 * - `b` behält je Merkmal nur die jüngsten, eine Reihe je Vorlage und Vorzeichen: Was die Regel ausnimmt, fällt damit als
 *   ganze Reihe weg und verdeckt keinen Treffer. Einer mehr als gezählt, weil der Beleg selbst darin stehen kann.
 */
export async function moeglicheDubletten(ids: readonly string[]): Promise<Map<string, DubletteInListe>> {
  if (ids.length === 0) return new Map();
  const gezeigt = sql`${sql.param([...ids])}::uuid[]`;
  const gezaehlt = sql.raw(String(DUBLETTEN_GEZAEHLT + 1));
  const juengste = juengsteZuerst(sql.raw("document_date"), sql.raw("uploaded_at"), sql.raw("id"));
  const rows = await db.execute<{ zu: string } & DubletteInListe>(sql`
    with nummern as materialized (
      select ${BELEG.id} as id, ${NUMMER} as nummer from ${schema.documents} where ${documentNotCancelled()}
    ),
    merkmale as materialized (
      select ${BELEG.id} as id, ${BELEG.vorlage} as vorlage, ${BELEG.vorzeichen} as vorzeichen, n.nummer, m.art, m.wert,
             ${schema.documents.documentDate} as document_date, ${schema.documents.uploadedAt} as uploaded_at
        from nummern n join ${schema.documents} on ${BELEG.id} = n.id
        cross join lateral ${lieferantMerkmale(LIEFERANT)} m
       where n.nummer in (select nummer from nummern where id = any(${gezeigt}) and nummer <> '')
    ),
    treffer as (
      select distinct p.id as zu, b.id, b.document_date, b.uploaded_at
        from merkmale p
        join (
          select *, row_number() over (partition by nummer, art, wert, vorlage, vorzeichen order by ${juengste}) as rang from merkmale
        ) b on b.nummer = p.nummer and b.art = p.art and b.wert = p.wert and ${keineAusnahme(zeile("p"), zeile("b"))}
       where p.id = any(${gezeigt}) and b.rang <= ${gezaehlt} + 1
    ),
    juengster as (
      select distinct on (zu) zu, id, least(count(*) over (partition by zu), ${gezaehlt})::int as anzahl from treffer order by zu, ${juengste}
    )
    select j.zu, j.anzahl, j.id, ${zumAnzeigen(schema.documents.invoiceNumber)} as "invoiceNumber",
           ${zumAnzeigen(schema.documents.supplierName)} as "supplierName", ${schema.documents.documentDate} as "documentDate"
      from juengster j join ${schema.documents} on ${schema.documents.id} = j.id`);
  return new Map(rows.map(({ zu, ...dublette }) => [zu, dublette]));
}
