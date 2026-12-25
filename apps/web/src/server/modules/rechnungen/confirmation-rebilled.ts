import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { invoicedByPosition } from "./confirmation-invoiced.ts";
import { onInvoice } from "./delivery-note-billed.ts";
import { billedAlongside } from "./delivery-note-rebilled.ts";
import { orderState } from "./delivery-notes.ts";
import type { Invoice } from "./invoices.ts";
import { momentOf } from "./predecessors.ts";

/** Von wann bis wann (ms) die stornierte Rechnung galt */
async function periodOf(q: Db | Tx, invoiceId: string): Promise<{ from: number; to: number } | null> {
  const inv = schema.invoices;
  const storno = alias(inv, "storno");
  const [row] = await q
    .select({ from: momentOf(sql`${inv.createdAt}`), to: momentOf(sql`${storno.createdAt}`) })
    .from(inv)
    .innerJoin(storno, and(eq(storno.correctsId, inv.id), eq(storno.kind, "storno"), eq(storno.status, "final")))
    .where(eq(inv.id, invoiceId));
  return row ?? null;
}

/**
 * Gegenstück zu `rebilledProblems` (#3546): Was gegen den Ersatz einer Rechnung zur Auftragsbestätigung spricht, weil ihre
 * Lieferung seit dem Storno aus einem Lieferschein neu berechnet ist. Sie nennt keinen, also entscheidet die Menge: Mit dem
 * Ersatz wäre mehr berechnet als bestätigt oder geliefert. Was schon neben ihr aus Lieferscheinen berechnet war, sperrt
 * nicht, sonst ginge der Ersatz einer Vorausrechnung nicht mehr. Gerechnet wird mit den Positionen des Originals, der
 * Ersatz berechnet dieselbe Leistung und nennt über die REST-API keine Bestätigung.
 */
export async function confirmationRebilledProblem(q: Db | Tx, original: Invoice, replacementId: string): Promise<string | null> {
  const confirmationId = original.orderConfirmationId;
  if (!confirmationId) return null;
  const l = schema.invoiceLines;
  const own = await q
    .select({ position: sql<number>`${l.confirmationPosition}`, quantity: sql<string>`sum(${l.quantity})` })
    .from(l)
    .where(and(eq(l.invoiceId, original.id), isNotNull(l.confirmationPosition), isNull(l.deliveryNoteId)))
    .groupBy(l.confirmationPosition);
  const period = own.length > 0 ? await periodOf(q, original.id) : null;
  if (!period) return null;
  const { perInvoice } = await invoicedByPosition(q, confirmationId, replacementId);
  const fromNotes = [...new Set(perInvoice.filter((row) => row.deliveryNoteId && row.quantity > 0).map((row) => row.invoiceId))];
  const alongside = await billedAlongside(q, fromNotes, period);
  const { order } = await orderState(q, confirmationId);
  for (const { position, quantity } of own) {
    const billed = perInvoice.filter((row) => row.position === position);
    const later = billed.find((row) => row.deliveryNoteId && row.quantity > 0 && !alongside.has(row.invoiceId));
    const line = order.find((entry) => entry.position === position);
    const total = billed.reduce((sum, row) => sum + row.quantity, Number(quantity));
    if (!later || total <= Math.max(line?.quantity ?? 0, line?.delivered ?? 0)) continue;
    const [invoice] = await q.select({ number: schema.invoices.number }).from(schema.invoices).where(eq(schema.invoices.id, later.invoiceId));
    return `Die Lieferung ist seit dem Storno schon über einen Lieferschein auf ${onInvoice(invoice!)} berechnet; rechne einen offenen Rest an der Auftragsbestätigung ab`;
  }
  return null;
}
