import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { invoicedByPosition } from "./confirmation-invoiced.ts";
import { lineBillsConfirmation, onInvoice } from "./delivery-note-billed.ts";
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
 * Geliefert und noch nicht berechnet je Position, als das Original entstand (ms), nach dem damaligen Stand der Lieferscheine
 * und Rechnungen. Lieferungen, die erst danach kamen, kann es nur im Voraus berechnet haben.
 */
async function openWhenCreated(q: Db | Tx, originalId: string, confirmationId: string, created: number): Promise<Map<number, number>> {
  const before = (alias: string) => sql`${momentOf(sql.raw(`${alias}.created_at`))} < ${created}::float8`;
  const rows = await q.execute<{ position: number; quantity: string }>(sql`
    select position, sum(quantity) as quantity from (
      select (l ->> 'position')::int as position, (l ->> 'quantity')::bigint as quantity
        from delivery_notes n, jsonb_array_elements(n.document -> 'lines') l
       where n.order_confirmation_id = ${confirmationId} and ${before("n")}
         and not exists (select 1 from delivery_note_cancellations c where c.delivery_note_id = n.id and ${before("c")})
         and not exists (select 1 from delivery_notes r where r.replaces_id = n.id and ${before("r")})
      union all
      select invoice_lines.confirmation_position, -invoice_lines.quantity
        from invoice_lines join invoices on invoices.id = invoice_lines.invoice_id
       where ${lineBillsConfirmation(confirmationId)} and invoice_lines.confirmation_position is not null
         and invoices.kind = 'rechnung' and invoices.id <> ${originalId} and ${before("invoices")}
         and not exists (select 1 from invoices s where s.corrects_id = invoices.id and s.kind = 'storno' and s.status = 'final' and ${before("s")})
    ) moves group by position`);
  return new Map(rows.map((row) => [row.position, Number(row.quantity)]));
}

/**
 * Gegenstück zu `rebilledProblems` (#3546): Was gegen den Ersatz einer Rechnung zur Auftragsbestätigung spricht, weil ihre
 * Lieferung seit dem Storno aus einem Lieferschein neu berechnet ist. Sie nennt keinen, also entscheidet die Menge:
 * - Hat das Original nur berechnet, was damals geliefert und offen war, darf mit dem Ersatz nicht mehr berechnet sein als
 *   geliefert, insgesamt und in seinem Leistungszeitraum.
 * - Hat es im Voraus berechnet, gilt die bestätigte Menge, oder die gelieferte, wenn sie höher ist.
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
  const open = await openWhenCreated(q, original.id, confirmationId, period.from);
  for (const line of own) {
    const { position } = line;
    const quantity = Number(line.quantity);
    const rows = billed.filter((row) => row.position === position);
    const ordered = order.find((entry) => entry.position === position);
    const delivered = ordered?.delivered ?? 0;
    const over = (candidates: typeof rows, limit: number) => (sum(candidates) + quantity > limit ? candidates.find((row) => row.later) : undefined);
    const forDeliveries = quantity <= (open.get(position) ?? 0);
    const later =
      over(rows, forDeliveries ? delivered : Math.max(ordered?.quantity ?? 0, delivered)) ??
      (forDeliveries && from && to
        ? over(
            rows.filter((row) => row.from >= from && row.to <= to),
            sum(deliveries.filter((d) => d.position === position && d.date >= from && d.date <= to)),
          )
        : undefined);
    if (!later) continue;
    const [invoice] = await q.select({ number: schema.invoices.number }).from(schema.invoices).where(eq(schema.invoices.id, later.invoiceId));
    return `Die Lieferung ist seit dem Storno schon über einen Lieferschein auf ${onInvoice(invoice!)} berechnet; rechne einen offenen Rest an der Auftragsbestätigung ab`;
  }
  return null;
}
