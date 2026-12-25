import { and, eq, inArray, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { invoicedByPosition } from "./confirmation-invoiced.ts";
import { noteIdsOf } from "./delivery-note-billed.ts";
import { deliveredByConfirmation } from "./delivery-notes.ts";

/*
 * Lieferscheine, deren Rechnung storniert ist und deren Lieferung seitdem über die Auftragsbestätigung neu berechnet wurde
 * (#3546). Eine Rechnung dort nennt keinen Lieferschein, also entscheidet die Menge. Nur Rechnungen seit dem Storno können
 * die Lieferung enthalten: Vorher war sie belegt, eine ältere Rechnung steht für andere Lieferungen oder rechnet im Voraus ab.
 */

type Lines = readonly { deliveryNoteId?: string | null; confirmationPosition?: number | null; quantity: number }[];

/** Wann die Rechnung des Lieferscheins zuletzt storniert wurde (ms), das früheste über alle; null, wenn keiner auf einer stornierten stand */
async function releasedAt(q: Db | Tx, noteIds: string[]): Promise<number | null> {
  const l = schema.invoiceLines;
  const storno = schema.invoices;
  const rows = await q
    .select({ at: sql<number>`floor(extract(epoch from max(${storno.createdAt})) * 1000)::float8` })
    .from(l)
    .innerJoin(storno, eq(storno.correctsId, l.invoiceId))
    .where(and(inArray(l.deliveryNoteId, noteIds), eq(storno.kind, "storno"), eq(storno.status, "final")))
    .groupBy(l.deliveryNoteId);
  return rows.length > 0 ? Math.min(...rows.map((row) => row.at)) : null;
}

const sum = <T extends { quantity: number }>(rows: readonly T[]) => rows.reduce((total, row) => total + row.quantity, 0);

/** Was gegen einen neuen Entwurf mit diesen Positionen spricht, weil ihre Lieferung seit dem Storno neu berechnet ist */
export async function rebilledProblems(q: Db | Tx, lines: Lines): Promise<string[]> {
  const ids = noteIdsOf(lines);
  const since = await releasedAt(q, ids);
  if (since === null) return [];
  const n = schema.deliveryNotes;
  const notes = await q.select({ id: n.id, number: n.number, confirmationId: n.orderConfirmationId, document: n.document }).from(n).where(inArray(n.id, ids));
  const confirmationIds = [...new Set(notes.flatMap((note) => note.confirmationId ?? []))];
  const delivered = await deliveredByConfirmation(q, confirmationIds);
  const problems: string[] = [];
  for (const confirmationId of confirmationIds) {
    const own = notes.filter((note) => note.confirmationId === confirmationId);
    const { perInvoice } = await invoicedByPosition(q, confirmationId);
    const rebilled = (position: number) => {
      const ownDelivered = sum(own.flatMap((note) => note.document.lines.filter((line) => line.position === position)));
      const ownBilled = sum(lines.filter((line) => line.confirmationPosition === position && own.some((note) => note.id === line.deliveryNoteId)));
      const others = perInvoice.filter((row) => row.position === position);
      const later = others.filter((row) => !row.deliveryNoteId && row.recordedAt >= since);
      // Was die übrigen Rechnungen von den anderen Lieferungen lassen, können die späteren berechnen, ohne diese zu treffen
      const otherDeliveries = (delivered.get(`${confirmationId}:${position}`) ?? 0) - ownDelivered;
      const free = Math.max(0, otherDeliveries - (sum(others) - sum(later)));
      return ownBilled > 0 && sum(later) > free + Math.max(0, ownDelivered - ownBilled);
    };
    for (const note of own) {
      if (!note.document.lines.some((line) => rebilled(line.position))) continue;
      problems.push(
        `Lieferschein ${note.number} ist seit dem Storno über die Auftragsbestätigung ${note.document.reference?.number ?? ""} schon ganz oder teilweise berechnet; rechne einen offenen Rest dort ab`,
      );
    }
  }
  return problems;
}
