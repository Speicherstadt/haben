import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { deliveriesKnownAt, invoicedAt, type KnownDelivery } from "./confirmation-known-deliveries.ts";
import { invoicedByPosition } from "./confirmation-invoiced.ts";
import { onInvoice } from "./delivery-note-billed.ts";
import { billedAlongside } from "./delivery-note-rebilled.ts";
import { orderState } from "./delivery-notes.ts";
import type { Invoice } from "./invoices.ts";
import { momentOf } from "./predecessors.ts";

/** Von wann bis wann (ms) die stornierte Rechnung galt und wann sie festgeschrieben wurde */
async function periodOf(q: Db | Tx, invoiceId: string): Promise<{ from: number; to: number; locked: number } | null> {
  const inv = schema.invoices;
  const storno = alias(inv, "storno");
  const [row] = await q
    .select({ from: momentOf(sql`${inv.createdAt}`), to: momentOf(sql`${storno.createdAt}`), locked: momentOf(sql`${inv.lockedAt}`) })
    .from(inv)
    .innerJoin(storno, and(eq(storno.correctsId, inv.id), eq(storno.kind, "storno"), eq(storno.status, "final")))
    .where(eq(inv.id, invoiceId));
  return row ?? null;
}

/** Was an der Bestätigung berechnet ist, ohne andere Entwürfe zum selben Ersatz; `later` = aus einem Lieferschein erst seit dem Storno */
async function billedNow(q: Db | Tx, original: Invoice, confirmationId: string, period: { from: number; to: number }) {
  const inv = schema.invoices;
  const replacements = await q.select({ id: inv.id }).from(inv).where(eq(inv.replacesInvoiceId, original.id));
  const { perInvoice } = await invoicedByPosition(q, confirmationId);
  const billed = perInvoice.filter((row) => row.quantity > 0 && !replacements.some(({ id }) => id === row.invoiceId));
  const fromNotes = [...new Set(billed.filter((row) => row.deliveryNoteId).map((row) => row.invoiceId))];
  const alongside = await billedAlongside(q, fromNotes, period);
  return billed.map((row) => ({ ...row, later: row.deliveryNoteId !== null && !alongside.has(row.invoiceId) }));
}

const sum = (rows: readonly { quantity: number }[]) => rows.reduce((total, row) => total + row.quantity, 0);

type Billed = Awaited<ReturnType<typeof billedNow>>;

/**
 * Ist mit `quantity` von den Lieferungen `known`, die beim Festschreiben des Originals offen oder berechnet waren, mehr
 * berechnet als geliefert? Gezählt wird über den Lieferschein und seine Korrekturen; Rechnungen ohne Lieferschein zählen,
 * wenn es sie damals schon gab. Deckten die Lieferungen im Leistungszeitraum des Originals dessen Menge, gelten nur sie,
 * sonst war der Zeitraum geplant. Geliefert ist die heutige Menge: Ein seitdem stornierter Lieferschein deckt nichts mehr,
 * der neue nennt ihn nicht.
 */
function overKnown(original: Invoice, quantity: number, rows: Billed, known: KnownDelivery[], locked: number): boolean {
  const from = original.serviceFrom ?? original.serviceTo;
  const to = original.serviceTo ?? original.serviceFrom;
  const inPeriod = (first: string, last: string) => from !== null && to !== null && first >= from && last <= to;
  const inside = known.filter((d) => inPeriod(d.date, d.date));
  const byPeriod = sum(inside) >= quantity;
  const covered = byPeriod ? inside : known;
  const noteIds = new Set(covered.flatMap((d) => d.noteIds));
  const counted = rows.filter((row) =>
    row.deliveryNoteId === null ? row.createdAt < locked && (!byPeriod || inPeriod(row.from, row.to)) : noteIds.has(row.deliveryNoteId),
  );
  return sum(counted) + quantity > sum(covered.map((d) => ({ quantity: d.current })));
}

/**
 * Gegenstück zu `rebilledProblems` (#3546): Was gegen den Ersatz einer Rechnung zur Auftragsbestätigung spricht, weil ihre
 * Lieferung seit dem Storno aus einem Lieferschein neu berechnet ist. Sie nennt keinen, also entscheidet die Menge:
 * - Hat das Original nur berechnet, was beim Festschreiben geliefert und offen war, darf mit dem Ersatz nicht mehr berechnet
 *   sein als geliefert, insgesamt und von diesen Lieferungen (`overKnown`).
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
  const billed = await billedNow(q, original, confirmationId, period);
  const { order } = await orderState(q, confirmationId);
  const known = await deliveriesKnownAt(q, confirmationId, period.locked);
  const invoiced = await invoicedAt(q, confirmationId, original.id, period.locked);
  for (const line of own) {
    const { position } = line;
    const quantity = Number(line.quantity);
    const rows = billed.filter((row) => row.position === position);
    const later = rows.find((row) => row.later);
    if (!later) continue;
    const ordered = order.find((entry) => entry.position === position);
    const delivered = ordered?.delivered ?? 0;
    const knownHere = known.filter((d) => d.position === position);
    const forDeliveries = quantity <= sum(knownHere) - (invoiced.get(position) ?? 0);
    const limit = forDeliveries ? delivered : Math.max(ordered?.quantity ?? 0, delivered);
    if (sum(rows) + quantity <= limit && !(forDeliveries && overKnown(original, quantity, rows, knownHere, period.locked))) continue;
    const [invoice] = await q.select({ number: schema.invoices.number }).from(schema.invoices).where(eq(schema.invoices.id, later.invoiceId));
    return `Die Lieferung ist seit dem Storno schon über einen Lieferschein auf ${onInvoice(invoice!)} berechnet; rechne einen offenen Rest an der Auftragsbestätigung ab`;
  }
  return null;
}
