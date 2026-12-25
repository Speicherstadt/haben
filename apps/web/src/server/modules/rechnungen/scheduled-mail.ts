import { type Bundesland, berlinDateHour, sendTimeLabel, suggestedSendTime } from "@haben/core";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { MailError } from "../mail/index.ts";
import { replacedByNumber } from "./quote-revision.ts";

/*
 * Geplanter Versand (#4062): der Eintrag je Dokument, sein Stand und wer gerade sendet. Planen und Senden stehen in
 * scheduled-mail-run.ts. Vor jedem Versand, zum Termin wie von Hand, geht der Eintrag in einer eigenen Transaktion auf
 * `sending`; nur wer ihn so übernimmt, sendet.
 */

const mails = schema.scheduledMails;
type Row = typeof mails.$inferSelect;

/** Festgeschriebene Rechnung (auch Storno und Korrektur) oder festgeschriebenes Angebot */
export interface MailDocument {
  kind: "rechnung" | "angebot";
  id: string;
}

const column = (doc: MailDocument) => (doc.kind === "rechnung" ? mails.invoiceId : mails.quoteId);
export const documentColumns = (doc: MailDocument) => (doc.kind === "rechnung" ? { invoiceId: doc.id } : { quoteId: doc.id });
export const documentOf = (row: Pick<Row, "invoiceId" | "quoteId">): MailDocument =>
  row.invoiceId ? { kind: "rechnung", id: row.invoiceId } : { kind: "angebot", id: row.quoteId! };

const OPEN = ["planned", "sending", "failed"] as const;
const SENDING = "Die geplante E-Mail wird gerade gesendet. Lade die Seite gleich neu.";

/** Der offene Eintrag des Dokuments, gesperrt bis zum Ende der Transaktion; wirft, wenn ihn gerade jemand sendet */
export async function lockOpen(tx: Tx, doc: MailDocument): Promise<Row | null> {
  const [row] = await tx
    .select()
    .from(mails)
    .where(and(eq(column(doc), doc.id), inArray(mails.status, [...OPEN])))
    .for("update");
  if (row?.status === "sending") throw new MailError(SENDING);
  return row ?? null;
}

/** Warum ein geplanter Versand dieses Dokuments nicht mehr hinausgehen soll; null, wenn nichts dagegen spricht */
export async function dropReason(doc: MailDocument): Promise<string | null> {
  if (doc.kind === "angebot") {
    const next = await replacedByNumber(doc.id);
    if (next) return `Das Angebot ist ersetzt durch ${next}.`;
    const [quote] = await db.select({ decision: schema.quotes.decision }).from(schema.quotes).where(eq(schema.quotes.id, doc.id));
    return quote?.decision ? `Das Angebot ist ${quote.decision}.` : null;
  }
  // Ersetzen lässt sich nur eine stornierte Rechnung; eine Korrektur lässt sie gelten
  const { invoices } = schema;
  const [storno] = await db
    .select({ number: invoices.number })
    .from(invoices)
    .where(and(eq(invoices.correctsId, doc.id), eq(invoices.kind, "storno"), eq(invoices.status, "final")));
  return storno ? `Die Rechnung ist storniert mit ${storno.number}.` : null;
}

/**
 * Was am Dokument über den geplanten Versand steht: der offene Eintrag oder der Vermerk, wenn der letzte entfiel. Null, wenn nichts
 * geplant ist, der Versand abgebrochen wurde oder schon im Protokoll steht. Ein überholtes Dokument gilt sofort als entfallen, auch
 * bevor der nächste Lauf es einträgt.
 */
export async function scheduledMailOf(doc: MailDocument, now = new Date()) {
  const [row] = await db
    .select()
    .from(mails)
    .where(eq(column(doc), doc.id))
    .orderBy(desc(mails.createdAt))
    .limit(1);
  if (!row || row.status === "sent" || row.status === "cancelled") return null;
  const reason = row.status === "planned" || row.status === "failed" ? await dropReason(doc) : null;
  return {
    status: reason ? ("dropped" as const) : row.status,
    note: reason ?? row.note,
    label: sendTimeLabel(row.sendAt, now),
    to: row.recipient,
  };
}

export type ScheduledMail = NonNullable<Awaited<ReturnType<typeof scheduledMailOf>>>;

/**
 * Für das Formular: der vorgeschlagene Termin und, wenn schon einer geplant ist oder scheiterte, der gewählte Inhalt. Null, wenn sich
 * für das Dokument nichts mehr planen lässt.
 */
export async function scheduleDraft(doc: MailDocument, now = new Date()) {
  if (await dropReason(doc)) return null;
  const [row] = await db
    .select()
    .from(mails)
    .where(and(eq(column(doc), doc.id), inArray(mails.status, ["planned", "failed"])));
  const [company] = await db.select({ bundesland: schema.company.bundesland }).from(schema.company);
  const suggestion = suggestedSendTime(now, (company?.bundesland as Bundesland | null) ?? null);
  if (!row) return { suggestion, planned: null };
  return {
    suggestion,
    planned: {
      // Ein gescheiterter Termin liegt in der Vergangenheit und lässt sich nicht noch einmal wählen
      ...(row.status === "planned" ? berlinDateHour(row.sendAt) : suggestion),
      to: row.recipient,
      subject: row.subject,
      body: row.body,
      copyToMe: row.copyToMe,
      ansprechpartnerCopy: row.contactPersonCopy,
      attachmentIds: row.attachmentIds,
    },
  };
}

/** Nimmt einen geplanten Versand zurück oder verwirft einen gescheiterten */
export async function cancelScheduledMail(actor: string, doc: MailDocument): Promise<void> {
  await withActor(actor, async (tx) => {
    const row = await lockOpen(tx, doc);
    if (!row) throw new MailError("Für dieses Dokument ist kein Versand geplant.");
    await tx.update(mails).set({ status: "cancelled", note: null, updatedAt: new Date() }).where(eq(mails.id, row.id));
  });
}

/** Trägt ein, was aus einem übernommenen Eintrag wurde */
export async function settle(actor: string, id: string, status: Row["status"], note: string | null, now = new Date()): Promise<void> {
  await withActor(actor, (tx) =>
    tx
      .update(mails)
      .set({ status, note, updatedAt: now })
      .where(and(eq(mails.id, id), eq(mails.status, "sending"))),
  );
}

/**
 * Versand von Hand: übernimmt zuerst einen geplanten, damit nicht beide senden. Gelingt der Versand, entfällt der geplante mit einem
 * Vermerk; sonst steht der Eintrag wieder da wie zuvor.
 */
export async function sendByHand<T extends { ok: boolean }>(actor: string, doc: MailDocument, deliver: () => Promise<T>): Promise<T> {
  const held = await withActor(actor, async (tx) => {
    const row = await lockOpen(tx, doc);
    if (row) await tx.update(mails).set({ status: "sending", note: null, updatedAt: new Date() }).where(eq(mails.id, row.id));
    return row;
  });
  if (!held) return deliver();
  try {
    const result = await deliver();
    await (result.ok ? settle(actor, held.id, "dropped", "Schon vorher gesendet.") : settle(actor, held.id, held.status, held.note));
    return result;
  } catch (error) {
    await settle(actor, held.id, held.status, held.note);
    throw error;
  }
}

/** Gescheiterte und liegengebliebene für „Zu erledigen“, der älteste Termin zuerst */
export async function failedScheduledMails(now = new Date()) {
  const { invoices, quotes } = schema;
  const rows = await db
    .select({
      invoiceId: mails.invoiceId,
      quoteId: mails.quoteId,
      sendAt: mails.sendAt,
      note: mails.note,
      number: sql<string>`coalesce(${invoices.number}, ${quotes.number})`,
      customer: sql<string>`coalesce(${invoices.buyer}->>'name', ${quotes.buyer}->>'name', '')`,
    })
    .from(mails)
    .leftJoin(invoices, eq(invoices.id, mails.invoiceId))
    .leftJoin(quotes, eq(quotes.id, mails.quoteId))
    .where(eq(mails.status, "failed"))
    .orderBy(mails.sendAt, mails.createdAt);
  return rows.map(({ invoiceId, quoteId, sendAt, note, ...rest }) => ({
    ...documentOf({ invoiceId, quoteId }),
    ...rest,
    label: sendTimeLabel(sendAt, now),
    note: note ?? "",
  }));
}
