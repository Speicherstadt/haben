import { and, asc, eq } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { angekuendigterAbschlagSql, inVorlageSql, vorlagegrundlageSql } from "../../db/vorlagegrundlage.ts";
import { ABLEGEN_GRUND, belegZustand, istVorlagegrundlage, VORLAGE_BUCHEN_TEXT, VORLAGE_HINWEIS, type BelegZustand } from "../../../lib/belegliste.ts";

export {
  angekuendigterAbschlagSql,
  angekuendigterAbschlagText,
  inVorlageRaw,
  inVorlageSql,
  inVorlageText,
  vorlagegrundlageRaw,
  vorlagegrundlageSql,
  vorlagegrundlageText,
} from "../../db/vorlagegrundlage.ts";

export { ABLEGEN_GRUND, VORLAGE_BUCHEN_TEXT, VORLAGE_HINWEIS };

/** true, wenn der Beleg ein abgelegtes oder in eine Vorlage übernommenes Original ist */
export async function istVorlagegrundlageLautDb(id: string, q: Db | Tx = db): Promise<boolean> {
  const [row] = await q
    .select({ treffer: vorlagegrundlageSql(schema.documents) })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return row?.treffer ?? false;
}

/** „In Vorlage übernommen“ für einen Beleg, für die Detailseite (Muster keinBelegLautKi) */
export async function inVorlageLautKi(id: string, q: Db | Tx = db): Promise<boolean> {
  const [row] = await q
    .select({ inVorlage: inVorlageSql(schema.documents) })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return row?.inVorlage ?? false;
}

/** Hinweis „angekündigter Abschlag“ und abgeleitete Übernahme in einer Abfrage, für die Detailseite (#3298) */
export async function vorlageHinweiseLautKi(id: string, q: Db | Tx = db): Promise<{ inVorlage: boolean; angekuendigterAbschlag: boolean }> {
  const [row] = await q
    .select({ inVorlage: inVorlageSql(schema.documents), angekuendigterAbschlag: angekuendigterAbschlagSql(schema.documents) })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return { inVorlage: row?.inVorlage ?? false, angekuendigterAbschlag: row?.angekuendigterAbschlag ?? false };
}

/** Der wirksame Zustand eines Belegs; `abgelegt` geht vor `in_vorlage` (#3298) */
export function zustandVon(doc: { status: "neu" | "gebucht" | "wartend"; abgelegtAm?: Date | string | null }, inVorlage: boolean): BelegZustand {
  const abgelegtAm = doc.abgelegtAm ? (doc.abgelegtAm instanceof Date ? doc.abgelegtAm.toISOString() : doc.abgelegtAm) : null;
  return belegZustand({ status: doc.status, abgelegtAm, inVorlage });
}

/** Dauerbelege, deren Datei dieselbe ist wie die dieses Belegs; mehrere möglich (#3298) */
export async function vorlagenZumBeleg(id: string, q: Db | Tx = db): Promise<{ id: string; name: string }[]> {
  const [doc] = await q.select({ sha256: schema.documents.sha256 }).from(schema.documents).where(eq(schema.documents.id, id));
  if (!doc) return [];
  return vorlagenZumSha(doc.sha256, q);
}

/** Dauerbelege zu einer Datei (SHA-256), nach Namen sortiert */
export async function vorlagenZumSha(sha256: string, q: Db | Tx = db): Promise<{ id: string; name: string }[]> {
  return q
    .select({ id: schema.recurringDocuments.id, name: schema.recurringDocuments.name })
    .from(schema.recurringDocuments)
    .where(eq(schema.recurringDocuments.sha256, sha256))
    .orderBy(asc(schema.recurringDocuments.name), asc(schema.recurringDocuments.id));
}

/** Ablegen nur an Originalen, die noch offen und weder abgelegt noch in Vorlage übernommen sind */
export async function ablegenMoeglich(
  doc: { status: "neu" | "gebucht" | "wartend"; recurringDocumentId: string | null; abgelegtAm: Date | null },
  inVorlage: boolean,
): Promise<boolean> {
  return doc.status === "neu" && doc.recurringDocumentId === null && !doc.abgelegtAm && !inVorlage && !istVorlagegrundlage(zustandVon(doc, inVorlage));
}

/** Prüft im Transaktionskontext, ob der Beleg abgelegt oder in Vorlage übernommen ist */
export async function vorlagegrundlageInTx(tx: Tx, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ treffer: vorlagegrundlageSql(schema.documents) })
    .from(schema.documents)
    .where(eq(schema.documents.id, id));
  return row?.treffer ?? false;
}

/** Belege, die beim Löschen einer Vorlage nicht mehr blockieren: nur Originale mit hängender Vorlage (#3298) */
export async function vorlagenZuShaInTx(tx: Tx, sha256: string): Promise<{ id: string; name: string }[]> {
  return tx
    .select({ id: schema.recurringDocuments.id, name: schema.recurringDocuments.name })
    .from(schema.recurringDocuments)
    .where(and(eq(schema.recurringDocuments.sha256, sha256)))
    .orderBy(asc(schema.recurringDocuments.name), asc(schema.recurringDocuments.id));
}
