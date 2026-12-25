import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { invoicedByPosition } from "./confirmation-invoiced.ts";
import { onInvoice } from "./delivery-note-billed.ts";
import { billedAlongside } from "./delivery-note-rebilled.ts";
import { deliveriesOfConfirmation, orderState } from "./delivery-notes.ts";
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

/** Was seit dem Storno des Originals an der Bestätigung berechnet ist und was geliefert ist, ohne andere Entwürfe zum selben Ersatz */
async function stateOf(q: Db | Tx, original: Invoice, confirmationId: string, period: { from: number; to: number }) {
  const inv = schema.invoices;
  const replacements = await q.select({ id: inv.id }).from(inv).where(eq(inv.replacesInvoiceId, original.id));
  const { perInvoice } = await invoicedByPosition(q, confirmationId);
  const billed = perInvoice.filter((row) => row.quantity > 0 && !replacements.some(({ id }) => id === row.invoiceId));
  const fromNotes = [...new Set(billed.filter((row) => row.deliveryNoteId).map((row) => row.invoiceId))];
  const alongside = await billedAlongside(q, fromNotes, period);
  const deliveries = (await deliveriesOfConfirmation(q, confirmationId)).map((d) => ({ ...d, date: d.versions.at(-1)!.date }));
  return { billed: billed.map((row) => ({ ...row, later: row.deliveryNoteId !== null && !alongside.has(row.invoiceId) })), deliveries };
}

const sum = (rows: readonly { quantity: number }[]) => rows.reduce((total, row) => total + row.quantity, 0);

/**
 * Gegenstück zu `rebilledProblems` (#3546): Was gegen den Ersatz einer Rechnung zur Auftragsbestätigung spricht, weil ihre
 * Lieferung seit dem Storno aus einem Lieferschein neu berechnet ist. Sie nennt keinen, also entscheidet die Menge. Gesperrt
 * ist der Ersatz, wenn mit ihm mehr berechnet wäre
 * - als bestätigt oder geliefert, oder
 * - als an den Lieferdaten geliefert, die das Original nennt („Nur Geliefertes berechnen“).
 * Was schon neben dem Original aus Lieferscheinen berechnet war, sperrt nicht, sonst ginge der Ersatz einer Vorausrechnung
 * nicht mehr.
 */
export async function confirmationRebilledProblem(q: Db | Tx, original: Invoice): Promise<string | null> {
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
  const { billed, deliveries } = await stateOf(q, original, confirmationId, period);
  const { order } = await orderState(q, confirmationId);
  const from = original.serviceFrom ?? original.serviceTo;
  const to = original.serviceTo ?? original.serviceFrom;
  // Beginnt und endet der Zeitraum an Lieferdaten, steht das Original für diese Lieferungen; ein geplanter tut das nicht
  const forDeliveries = deliveries.some((d) => d.date === from) && deliveries.some((d) => d.date === to);
  for (const line of own) {
    const rows = billed.filter((row) => row.position === line.position);
    const ordered = order.find((entry) => entry.position === line.position);
    const over = (candidates: typeof rows, limit: number) =>
      sum(candidates) + Number(line.quantity) > limit ? candidates.find((row) => row.later) : undefined;
    const delivered = deliveries.filter((d) => d.position === line.position && d.date >= from! && d.date <= to!);
    const later =
      over(rows, Math.max(ordered?.quantity ?? 0, ordered?.delivered ?? 0)) ??
      (forDeliveries
        ? over(
            rows.filter((row) => row.from >= from! && row.to <= to!),
            sum(delivered),
          )
        : undefined);
    if (!later) continue;
    const [invoice] = await q.select({ number: schema.invoices.number }).from(schema.invoices).where(eq(schema.invoices.id, later.invoiceId));
    return `Die Lieferung ist seit dem Storno schon über einen Lieferschein auf ${onInvoice(invoice!)} berechnet; rechne einen offenen Rest an der Auftragsbestätigung ab`;
  }
  return null;
}
