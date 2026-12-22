import { type ExpenseCategory, gelernteBezahlung, mostFrequent, PRIVATENTNAHME, ustIdVergleichbar, type Zahlweg } from "@haben/core";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { documentNotCancelled } from "../../db/document-cancelled.ts";
import type { ExtractedFields } from "./extraction.ts";

/*
 * Vorschläge für einen Beleg aus den gebuchten Belegen desselben Lieferanten (#295), ohne KI-Modell: Kategorie und
 * Bezahlung, mit Anzahl und Zeitpunkt der letzten Buchung für die Begründung. Ein stornierter Beleg war oft falsch
 * erfasst und zählt nicht.
 */

/** Wie der Lieferant eines Belegs erkannt wird: gewählter Kontakt, USt-IdNr. oder Name (ohne Groß- und Kleinschreibung) */
export interface Lieferant {
  supplierName: string;
  supplierUstId: string;
  supplierContactId: string | null;
}

/** Dieselben Merkmale in SQL, als Parameter oder als Spalten eines zweiten Belegs: Name ohne Rand, USt-IdNr. wie ustIdVergleichbar */
export interface LieferantSql {
  name: SQL;
  ustId: SQL;
  contactId: SQL;
}

/**
 * Belege desselben Lieferanten: derselbe Kontakt, dieselbe USt-IdNr. oder derselbe Name, dieselben Merkmale wie
 * lieferantGruppen in packages/core/src/lieferant.ts, hier als Filter in SQL; ein leeres Merkmal passt zu keinem Beleg
 */
export const lieferantGleichSql = ({ name, ustId, contactId }: LieferantSql): SQL =>
  sql`(${schema.documents.supplierContactId} = ${contactId}
    or (${ustId} <> '' and ${schema.documents.supplierUstId} = ${ustId})
    or (${name} <> '' and lower(btrim(${schema.documents.supplierName})) = lower(${name})))`;

/** lieferantGleichSql zu Werten; null ohne jedes Merkmal */
function lieferantGleich({ supplierName, supplierUstId, supplierContactId }: Lieferant): SQL | null {
  const name = supplierName.trim();
  // Wie updateDocument sie speichert, damit auch die Eingabe vor dem Speichern passt
  const ustId = ustIdVergleichbar(supplierUstId);
  if (!supplierContactId && !ustId && !name) return null;
  return lieferantGleichSql({ name: sql`${name}::text`, ustId: sql`${ustId}::text`, contactId: sql`${supplierContactId}::uuid` });
}

/** Gebuchte, nicht stornierte Belege desselben Lieferanten; null ohne jedes Merkmal */
function desselbenLieferanten(lieferant: Lieferant): SQL | null {
  const gleich = lieferantGleich(lieferant);
  return gleich ? (and(eq(schema.documents.status, "gebucht"), documentNotCancelled(), gleich) ?? null) : null;
}

/**
 * Kategorie aus den gebuchten Belegen desselben Lieferanten: die häufigste, bei Gleichstand die zuletzt gebuchte, mit
 * Anzahl und letzter Buchung für die Begründung („7 von 9 Belegen als Software gebucht, zuletzt am …“). Ein aufgeteilter
 * Beleg zählt bei jeder seiner Kategorien, insgesamt aber einmal. Die Privatentnahme ist keine Kategorie eines Belegs
 * (BELEGKATEGORIEN, #1975) und wird nicht vorgeschlagen.
 */
export async function supplierCategory(lieferant: Lieferant): Promise<{ category: ExpenseCategory; count: number; total: number; last: string } | null> {
  const filter = desselbenLieferanten(lieferant);
  if (!filter) return null;
  const rows = await db.execute<{ category: string; count: number; last: string; total: number }>(sql`
    with belege as (
      select ${schema.documents.id} as id, ${schema.documents.category} as category, ${schema.documents.lockedAt} as locked_at
        from ${schema.documents} where ${filter}
    ),
    kategorien as (
      select b.id, coalesce(s.category, b.category) as category, b.locked_at
        from belege b left join ${schema.documentSplits} s on s.document_id = b.id
    )
    select category, count(distinct id)::int as count, max(locked_at) as last,
           (select count(distinct id) from kategorien where category is not null)::int as total
      from kategorien where category is not null and category <> ${PRIVATENTNAHME} group by category`);
  const total = rows[0]?.total ?? 0;
  const top = mostFrequent(
    rows.map((r) => ({ value: r.category as ExpenseCategory, count: r.count, last: new Date(r.last).toISOString() })),
    total,
  );
  return top ? { category: top.value, count: top.count, total: top.total, last: top.last } : null;
}

/** Bezahlung aus den gebuchten Belegen desselben Lieferanten, ab zwei Belegen mit Mehrheit (gelernteBezahlung) */
export async function supplierPayment(lieferant: Lieferant): Promise<{ payment: Zahlweg; count: number; total: number; last: string } | null> {
  const filter = desselbenLieferanten(lieferant);
  if (!filter) return null;
  const rows = await db
    .select({ payment: schema.documents.payment, count: sql<number>`count(*)::int`, last: sql<Date>`max(${schema.documents.lockedAt})` })
    .from(schema.documents)
    .where(filter)
    .groupBy(schema.documents.payment);
  const top = gelernteBezahlung(rows.map((r) => ({ value: r.payment, count: r.count, last: new Date(r.last).toISOString() })));
  return top ? { payment: top.value, count: top.count, total: top.total, last: top.last } : null;
}

/**
 * Kategorie und Bezahlung aus den gebuchten Belegen desselben Lieferanten gehen vor (#295), sonst die der Auslesung;
 * gebucht wird erst auf Bestätigung. Keine Ausgabe (eigene Ausgangsrechnung oder erhaltene Gutschrift, laut KI kein
 * Beleg): kein Vorschlag. Der Privatanteil kommt aus den Vorgaben der Firmendaten, z. B. Telefon 20 %.
 */
export async function vorschlaege(fields: ExtractedFields, categoryKnown: boolean, keineAusgabe: boolean, privateShares: Record<string, number>) {
  if (keineAusgabe) return { category: null, payment: null, privateShare: 0 };
  const lieferant = { supplierName: fields.supplierName, supplierUstId: fields.supplierUstId, supplierContactId: null };
  const category = (await supplierCategory(lieferant))?.category ?? (categoryKnown ? fields.category : null);
  const payment = (await supplierPayment(lieferant))?.payment ?? null;
  return { category, payment, privateShare: category ? (privateShares[category] ?? 0) : 0 };
}
