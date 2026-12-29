import { and, count, desc, eq, getTableColumns, inArray, notExists, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";

/** Das Abrufprotokoll des Postfachs für Belege: seitenweise lesen und übersprungene Anhänge als offene Hinweise, bis sie jemand abhakt (#4424) */

const { inboxDismissals, inboxMessages } = schema;

/** Beginn des Grundes an einer Mail, deren Verarbeitung scheiterte; ihr kann ein neuer Versuch folgen */
export const FAILED = "Verarbeitung fehlgeschlagen: ";
/** Statt eines Grundes je Anhang, wenn die geladene Mail keinen hat, der ein Beleg sein kann */
export const NO_ATTACHMENTS = "keine Anhänge";

const RETRY = " \\(nachgeholt( [1-9][0-9]*)?\\)$";
/** Länge des Teils der Message-ID, den ein nachgeholter Versuch in seinem Schlüssel behält */
const RETRY_BASE = 970;
/** Schlüssel für das Nachholen einer Mail, deren erster Versuch fehlschlug */
export const retryKey = (messageId: string, n: number) => `${messageId.slice(0, RETRY_BASE)}${n === 1 ? " (nachgeholt)" : ` (nachgeholt ${n})`}`;

/** So viele Hinweise zeigt die Belegseite höchstens; abgehakt rücken die übrigen nach */
const MAX_OPEN = 500;

/** Es fehlt etwas: Eine Mail ohne Anhang, wie sie Haben früher auch ins Protokoll schrieb, zählt nicht */
const hasSkipped = sql`(cardinality(${inboxMessages.skipped}) > 0 and ${inboxMessages.skipped} <> array[${NO_ATTACHMENTS}])`;

/** Zu einer gescheiterten Mail gibt es einen späteren Versuch: Dann zählt nur dessen Ergebnis */
function retried(): SQL {
  const later = alias(inboxMessages, "later");
  return sql`(starts_with(${inboxMessages.skipped}[1], ${FAILED}) and exists (select 1 from ${inboxMessages} ${sql.identifier("later")}
    where ${later.messageId} ~ ${RETRY} and ${later.createdAt} > ${inboxMessages.createdAt}
      and regexp_replace(${later.messageId}, ${RETRY}, '') = left(regexp_replace(${inboxMessages.messageId}, ${RETRY}, ''), ${RETRY_BASE}::int)))`;
}

const isOpen = () =>
  and(
    hasSkipped,
    notExists(db.select({ id: inboxDismissals.id }).from(inboxDismissals).where(eq(inboxDismissals.inboxMessageId, inboxMessages.id))),
    sql`not ${retried()}`,
  );

/** Mails mit übersprungenen Anhängen, die noch niemand abgehakt hat, die neueste zuerst; `total` zählt auch die über der Grenze */
export async function openSkippedMails() {
  const { id, sender, subject, direction, skipped, createdAt } = inboxMessages;
  const mails = await db
    .select({ id, sender, subject, direction, skipped, createdAt })
    .from(inboxMessages)
    .where(isOpen())
    .orderBy(desc(createdAt), desc(id))
    .limit(MAX_OPEN);
  if (mails.length < MAX_OPEN) return { mails, total: mails.length };
  const [row] = await db.select({ total: count() }).from(inboxMessages).where(isOpen());
  return { mails, total: row!.total };
}

export type OpenSkippedMail = Awaited<ReturnType<typeof openSkippedMails>>["mails"][number];

/** Hakt Hinweise ab; wer und wann steht im Änderungsprotokoll. Schon abgehakte und Mails ohne Hinweis ändern nichts */
export async function dismissSkippedMails(actor: string, ids: string[]): Promise<void> {
  await withActor(actor, async (tx) => {
    const open = await tx
      .select({ inboxMessageId: inboxMessages.id })
      .from(inboxMessages)
      .where(and(inArray(inboxMessages.id, ids), isOpen()));
    if (open.length > 0) await tx.insert(inboxDismissals).values(open).onConflictDoNothing({ target: inboxDismissals.inboxMessageId });
  });
}

export interface InboxLogFilter {
  /** Nur Mails mit übersprungenen Anhängen, auch abgehakte */
  skipped?: boolean;
  /** Ältere als diese Mail („Mehr anzeigen“) */
  before?: string;
  limit: number;
}

/** Eine Seite des Abrufprotokolls, die neueste Mail zuerst; `total` gilt für den Filter */
export async function inboxLog({ skipped = false, before, limit }: InboxLogFilter) {
  const filter = skipped ? hasSkipped : undefined;
  // Der Vergleich läuft in der Datenbank: Als Date verlöre der Zeitpunkt die Mikrosekunden, und Mails fehlten auf der nächsten Seite
  const older = before
    ? sql`(${inboxMessages.createdAt}, ${inboxMessages.id}) < (select b.created_at, b.id from ${inboxMessages} b where b.id = ${before})`
    : undefined;
  const rows = await db
    .select(getTableColumns(inboxMessages))
    .from(inboxMessages)
    .where(and(filter, older))
    .orderBy(desc(inboxMessages.createdAt), desc(inboxMessages.id))
    .limit(limit + 1);
  const [row] = await db.select({ total: count() }).from(inboxMessages).where(filter);
  return { mails: rows.slice(0, limit), hasMore: rows.length > limit, total: row!.total };
}

export type InboxLogMail = Awaited<ReturnType<typeof inboxLog>>["mails"][number];
