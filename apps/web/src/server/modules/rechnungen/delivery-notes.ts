import { deliveryRemainder, inMillis, overDeliveries, type Millis } from "@haben/core";
import { buildDeliveryNoteDraftPdf, buildDeliveryNotePdf } from "@haben/dokumente";
import { and, desc, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { ERSTES_JAHR, LETZTES_JAHR } from "../../../lib/jahre.ts";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { loadLetterhead, standardTexte, withCustomLayout } from "../stammdaten/index.ts";
import { deliveryNoteNumber } from "./delivery-note-number.ts";
import { deliveryNoteContent } from "./order-documents.ts";

/*
 * Lieferschein als eigener Beleg zur festgeschriebenen Auftragsbestätigung (#2479). Der Entwurf übernimmt die Positionen
 * der Bestätigung mit der noch offenen Menge; festgeschrieben bekommt er eine eigene Nummer je Jahr und sein PDF, nur
 * anhängbar wie die Bestätigung selbst. Bezug je Position ist (Bestätigung, `position` aus ihrem gespeicherten Dokument):
 * Das Dokument ist unveränderlich, die Nummer also fest. Als geliefert zählen nur festgeschriebene Lieferscheine, mehr als
 * offen zu liefern ist ein Hinweis, keine Sperre (Entscheidungen in #1572).
 */

export class DeliveryNoteError extends UserError {}

const date = z.iso.date().refine((value) => {
  const year = Number(value.slice(0, 4));
  return year >= ERSTES_JAHR && year <= LETZTES_JAHR;
}, `Das Datum muss zwischen ${ERSTES_JAHR} und ${LETZTES_JAHR} liegen.`);

export const deliveryNoteDraftSchema = z.strictObject({
  issueDate: date,
  deliveryDate: date,
  note: z.string().max(5000),
  lines: z.array(z.strictObject({ position: z.int().min(1).max(10_000), quantity: inMillis(z.number().int().min(0).max(1_000_000_000)) })).max(500),
});
export type DeliveryNoteDraftInput = z.input<typeof deliveryNoteDraftSchema>;

const drafts = schema.deliveryNoteDrafts;
const finals = schema.deliveryNotes;
const confirmations = schema.orderConfirmations;

/** Je Position der Bestätigung die auf festgeschriebenen Lieferscheinen gelieferte Menge */
async function deliveredByPosition(q: Db | Tx, confirmationId: string): Promise<Map<number, Millis>> {
  const rows = await q.execute<{ position: number; delivered: string }>(sql`
    select (l ->> 'position')::int as position, sum((l ->> 'quantity')::bigint) as delivered
      from ${finals}, jsonb_array_elements(${finals.document} -> 'lines') l
     where ${finals.orderConfirmationId} = ${confirmationId}
     group by 1`);
  return new Map(rows.map((r) => [Number(r.position), Number(r.delivered)]));
}

/** Bestätigung mit ihren Positionen und der schon gelieferten Menge je Position */
async function orderState(q: Db | Tx, confirmationId: string) {
  const [confirmation] = await q.select().from(confirmations).where(eq(confirmations.id, confirmationId));
  if (!confirmation) throw new DeliveryNoteError("Auftragsbestätigung nicht gefunden.");
  const delivered = await deliveredByPosition(q, confirmationId);
  // Optionale und alternative Positionen hat eine Bestätigung nicht, sie übernimmt nur die gewählten
  const order = confirmation.document.lines.map((line) => ({ ...line, delivered: delivered.get(line.position) ?? 0 }));
  return { confirmation, order };
}

async function lockDraft(tx: Tx, id: string) {
  const [draft] = await tx.select().from(drafts).where(eq(drafts.id, id)).for("update");
  if (!draft) throw new DeliveryNoteError("Lieferschein nicht gefunden oder schon festgeschrieben.");
  return draft;
}

/**
 * Neuer Entwurf zur Bestätigung: jede Position mit ihrer Restmenge. Geliefert wird am Ende des Leistungszeitraums der
 * Bestätigung wie beim Lieferschein auf Abruf (#1865), mit nur „Leistung ab“ an diesem Tag, ohne Leistungsdatum heute.
 */
export async function createDeliveryNoteDraft(actor: string, confirmationId: string, today: string): Promise<{ id: string }> {
  return withActor(actor, async (tx) => {
    const { confirmation, order } = await orderState(tx, confirmationId);
    const { fuss } = await standardTexte("lieferschein", tx);
    const [row] = await tx
      .insert(drafts)
      .values({
        orderConfirmationId: confirmationId,
        issueDate: today,
        deliveryDate: confirmation.document.serviceTo ?? confirmation.document.serviceFrom ?? today,
        note: fuss,
        lines: order.map((line) => ({ position: line.position, quantity: deliveryRemainder(line.quantity, line.delivered) })),
      })
      .returning({ id: drafts.id });
    return row!;
  });
}

export async function updateDeliveryNoteDraft(actor: string, id: string, input: DeliveryNoteDraftInput): Promise<void> {
  const values = deliveryNoteDraftSchema.parse(input);
  await withActor(actor, async (tx) => {
    const draft = await lockDraft(tx, id);
    const { order } = await orderState(tx, draft.orderConfirmationId);
    const known = new Set(order.map((line) => line.position));
    if (values.lines.some((line) => !known.has(line.position))) throw new DeliveryNoteError("Eine Position gehört nicht zur Auftragsbestätigung.");
    await tx
      .update(drafts)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(drafts.id, id));
  });
}

export async function deleteDeliveryNoteDraft(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    await lockDraft(tx, id);
    await tx.delete(drafts).where(eq(drafts.id, id));
  });
}

type Draft = typeof drafts.$inferSelect;

/** Inhalt des Lieferscheins aus dem Entwurf: Positionen der Bestätigung mit ihrer Nummer, ohne die ohne Menge */
async function draftContent(q: Db | Tx, draft: Draft) {
  const { confirmation, order } = await orderState(q, draft.orderConfirmationId);
  const quantities = new Map(draft.lines.map((line) => [line.position, line.quantity]));
  const doc = confirmation.document;
  // Die Lieferscheinnummer der Bestätigung nennt der Lieferschein nicht noch einmal
  const { despatchAdvice: _despatchAdvice, ...references } = doc.references ?? {};
  // ponytail: Eine Überschrift an einer ausgelassenen Position entfällt mit ihr, und gegliederte Nummern (2.1) rechnet der
  // Lieferschein aus seinen Positionen; bei Teillieferungen weichen sie dann ab (docs/angebote.md, Lieferscheine)
  const lines = order.filter((line) => (quantities.get(line.position) ?? 0) > 0).map((line) => ({ ...line, quantity: quantities.get(line.position)! }));
  const base = {
    number: confirmation.number,
    issueDate: confirmation.issueDate,
    date: draft.issueDate,
    deliveryDate: draft.deliveryDate,
    serviceFrom: doc.serviceFrom ?? null,
    seller: doc.seller,
    buyer: doc.buyer,
    contactId: confirmation.contactId,
    language: doc.language ?? "de",
    groupedNumbering: doc.groupedNumbering ?? false,
    references,
    deliveryAddress: doc.deliveryAddress ?? null,
    lines: lines.map((line) => ({
      ...line,
      detail: line.detail ?? "",
      itemNumber: line.itemNumber ?? "",
      heading: line.heading ?? "",
      subtotalAfter: line.subtotalAfter ?? false,
    })),
  };
  const content = await deliveryNoteContent(q, "auftragsbestaetigung", base, draft.note);
  // Die Positionen behalten die Nummer der Bestätigung; über sie zählt die Lieferung
  return { confirmation, content: { ...content, lines: content.lines.map((line, i) => ({ ...line, position: lines[i]!.position })) } };
}

/**
 * Festschreiben: Nummer nach dem Format aus den Einstellungen und PDF entstehen gemeinsam, der Entwurf weicht der
 * festgeschriebenen Zeile mit derselben id. Die Sperre schützt den Nummernkreis; gerendert wird vor dem ersten Schreiben
 * mit Audit-Eintrag, damit die Hash-Kette nicht für das Setzen gesperrt bleibt.
 */
export async function finalizeDeliveryNote(actor: string, id: string): Promise<{ id: string; number: string }> {
  return withActor(actor, async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('haben.lieferscheine'))`);
    const draft = await lockDraft(tx, id);
    const { confirmation, content } = await draftContent(tx, draft);
    // Mit dem Lieferschein bleibt die Annahme des Angebots fest (setQuoteDecision); bis zum Commit ändert sie niemand
    // Nach zurückgenommener Annahme entsteht kein Lieferschein mehr, sonst hielte er eine Antwort fest, die es nicht mehr gibt
    if (confirmation.quoteId) {
      const [quote] = await tx.select({ decision: schema.quotes.decision }).from(schema.quotes).where(eq(schema.quotes.id, confirmation.quoteId)).for("share");
      if (quote?.decision !== "angenommen") throw new DeliveryNoteError("Das Angebot zur Auftragsbestätigung ist nicht mehr angenommen.");
    }
    if (content.lines.length === 0) throw new DeliveryNoteError("Mindestens eine Position mit Menge eintragen.");
    const { number, numberYear, numberCounter } = await deliveryNoteNumber(tx, draft.issueDate, content.buyer.kundennummer);
    const document = { ...content, number };
    const pdf = await withCustomLayout("lieferschein", await loadLetterhead(tx), (letterhead) => buildDeliveryNotePdf({ ...document, ...letterhead }), tx);
    await tx.insert(finals).values({
      id,
      number,
      numberYear,
      numberCounter,
      issueDate: draft.issueDate,
      contactId: confirmation.contactId,
      orderConfirmationId: confirmation.id,
      document,
      pdf: Buffer.from(pdf),
    });
    await tx.delete(drafts).where(eq(drafts.id, id));
    return { id, number };
  });
}

/** Entwurf mit Mengen je Position der Bestätigung oder festgeschriebener Lieferschein; null, wenn es ihn nicht gibt */
export async function getDeliveryNote(id: string) {
  const [draft] = await db.select().from(drafts).where(eq(drafts.id, id));
  if (draft) {
    const { confirmation, order } = await orderState(db, draft.orderConfirmationId);
    const quantities = new Map(draft.lines.map((line) => [line.position, line.quantity]));
    const lines = order.map((line) => ({
      position: line.position,
      description: line.description,
      unit: line.unit,
      ordered: line.quantity,
      delivered: line.delivered,
      quantity: quantities.get(line.position) ?? 0,
    }));
    return {
      status: "draft" as const,
      id,
      number: null,
      issueDate: draft.issueDate,
      deliveryDate: draft.deliveryDate,
      note: draft.note,
      confirmation: { id: confirmation.id, number: confirmation.number, customer: confirmation.document.buyer.name },
      lines,
      overDeliveries: overDeliveries(lines),
    };
  }
  const [row] = await db
    .select({ number: finals.number, issueDate: finals.issueDate, confirmationId: finals.orderConfirmationId, document: finals.document })
    .from(finals)
    .where(eq(finals.id, id));
  if (!row) return null;
  const { document } = row;
  return {
    status: "final" as const,
    id,
    number: row.number,
    issueDate: row.issueDate,
    deliveryDate: document.deliveryDate,
    note: document.note ?? "",
    confirmation: { id: row.confirmationId, number: document.reference.number, customer: document.buyer.name },
    lines: document.lines.map((line) => ({ ...line, ordered: null, delivered: null })),
    overDeliveries: [],
  };
}

/** Lieferscheine zu Bestätigungen, Entwürfe zuerst, dann die festgeschriebenen absteigend nach Nummer */
export async function listDeliveryNotes(filter: { confirmationId: string } | { quoteId: string }) {
  const of = (column: typeof drafts.orderConfirmationId | typeof finals.orderConfirmationId) =>
    "confirmationId" in filter
      ? eq(column, filter.confirmationId)
      : sql`${column} in (select ${confirmations.id} from ${confirmations} where ${confirmations.quoteId} = ${filter.quoteId})`;
  const [open, done] = await Promise.all([
    db
      .select({ id: drafts.id, issueDate: drafts.issueDate, confirmationId: drafts.orderConfirmationId })
      .from(drafts)
      .where(of(drafts.orderConfirmationId))
      .orderBy(desc(drafts.createdAt)),
    db
      .select({ id: finals.id, number: finals.number, issueDate: finals.issueDate, confirmationId: finals.orderConfirmationId })
      .from(finals)
      .where(of(finals.orderConfirmationId))
      .orderBy(desc(finals.numberYear), desc(finals.numberCounter)),
  ]);
  return [...open.map((d) => ({ ...d, number: null, status: "draft" as const })), ...done.map((n) => ({ ...n, status: "final" as const }))];
}

/** Festgeschriebene Lieferscheine, neueste zuerst; wahlweise ein Jahr und ein Teil von Nummer, Kunde oder Nummer der Bestätigung (MCP) */
export async function listFinalDeliveryNotes(filter: { year?: number; search?: string }) {
  const customer = sql<string>`${finals.document} #>> '{buyer,name}'`;
  const confirmationNumber = sql<string>`${finals.document} #>> '{reference,number}'`;
  const term = filter.search?.trim();
  return db
    .select({
      id: finals.id,
      number: finals.number,
      issueDate: finals.issueDate,
      deliveryDate: sql<string>`${finals.document} ->> 'deliveryDate'`,
      customer,
      confirmationNumber,
    })
    .from(finals)
    .where(
      and(
        filter.year ? eq(finals.numberYear, filter.year) : undefined,
        term ? or(...[finals.number, customer, confirmationNumber].map((field) => sql`strpos(lower(${field}), lower(${term})) > 0`)) : undefined,
      ),
    )
    .orderBy(desc(finals.numberYear), desc(finals.numberCounter));
}

/** PDF: gespeichert, beim Entwurf frisch gesetzt mit „ENTWURF“ */
export async function deliveryNoteFile(id: string): Promise<{ pdf: Uint8Array; filename: string }> {
  const [row] = await db
    .select({ pdf: finals.pdf, number: finals.number, language: sql<string>`${finals.document} ->> 'language'` })
    .from(finals)
    .where(eq(finals.id, id));
  if (row) return { pdf: row.pdf, filename: `${row.language === "en" ? "Delivery-note" : "Lieferschein"}-${row.number}.pdf` };
  const [draft] = await db.select().from(drafts).where(eq(drafts.id, id));
  if (!draft) throw new DeliveryNoteError("Lieferschein nicht gefunden.");
  const { content } = await draftContent(db, draft);
  return withCustomLayout("lieferschein", await loadLetterhead(), (letterhead) => buildDeliveryNoteDraftPdf({ ...content, ...letterhead }));
}
