import { and, eq, inArray } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { type BounceScan, scanForBounces, type ScanPosition } from "./bounce-scan.ts";
import type { DeliveryReport } from "./delivery-report.ts";
import { errorCause } from "./error-cause.ts";
import { MailError } from "./errors.ts";
import { connectImap, imapClient, imapHostFor, withDeadline } from "./imap-client.ts";
import { loadMailSettings } from "./settings.ts";
import type { MailSettingsRow } from "./transport.ts";

/*
 * Unzustellbare Rechnungen, Angebote und Mahnungen (#4222): stündlich nach Zustellberichten sehen und sie über die Message-ID der eigenen
 * Mail zuordnen. Die Message-ID kennt, wer eine Mail von Haben bekam; ein gefälschter Bericht nennt also höchstens dessen Beleg, und
 * nur Adressen, an die Haben ihn geschickt hat.
 */

const BOUNCE_ACTOR = "system:zustellberichte";

/** Älteres sieht sich auch der erste Lauf nicht an: Mailserver geben nach wenigen Tagen auf (RFC 5321, 4.5.4.1) */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** So lange darf ein Lauf dauern */
const MAX_DURATION_MS = 10 * 60 * 1000;

const { mailBounces, mailBounceState, mailLog } = schema;

/** Postfach, zu dem der gemerkte Stand gehört */
const mailboxOf = (settings: MailSettingsRow) => `${settings.username ?? ""} ${imapHostFor(settings)}`;

async function loadState(settings: MailSettingsRow) {
  const [state] = await db
    .select()
    .from(mailBounceState)
    .where(and(eq(mailBounceState.id, 1), eq(mailBounceState.mailbox, mailboxOf(settings))));
  return state ?? null;
}

/** Wann Haben zuletzt nachgesehen hat und warum es zuletzt nicht ging; null, solange die Suche aus ist oder noch nicht lief */
export async function bounceCheckStatus() {
  const settings = await loadMailSettings();
  const state = settings?.bounceCheck ? await loadState(settings) : null;
  return state && { checkedAt: state.checkedAt, lastError: state.lastError };
}

async function scanMailbox(settings: MailSettingsRow, position: ScanPosition | null, since: Date): Promise<BounceScan> {
  const client = await imapClient(settings);
  return withDeadline(client, MAX_DURATION_MS, async () => {
    await connectImap(client);
    try {
      return await scanForBounces(client, position, since);
    } finally {
      await client.logout().catch(() => {});
    }
  });
}

/** Die Empfänger der Mail, die der Bericht als gescheitert nennt, geschrieben wie im Protokoll */
function failedRecipients(mail: Pick<typeof mailLog.$inferSelect, "recipient" | "cc" | "bcc">, failed: string[]): string[] {
  const addresses = [mail.recipient, mail.cc, mail.bcc].flatMap((list) => list?.split(",") ?? []).map((address) => address.trim());
  return addresses.filter((address) => failed.includes(address.toLowerCase()));
}

/** Hält fest, welche Empfänger der Bericht betrifft; einer zu einer fremden Mail ändert nichts. Liefert die Zahl neuer Hinweise */
async function record(tx: Tx, { messageId, failed }: DeliveryReport, reportedAt: Date): Promise<number> {
  const [mail] = await tx
    .select({ id: mailLog.id, recipient: mailLog.recipient, cc: mailLog.cc, bcc: mailLog.bcc })
    .from(mailLog)
    .where(
      and(eq(mailLog.messageId, messageId), inArray(mailLog.kind, ["rechnung", "mahnung", "ratenzahlung", "angebot", "nachfassen", "auftragsbestaetigung"])),
    );
  const recipients = mail ? failedRecipients(mail, failed) : [];
  if (!mail || recipients.length === 0) return 0;
  const added = await tx
    .insert(mailBounces)
    .values(recipients.map((recipient) => ({ mailLogId: mail.id, recipient, reportedAt })))
    .onConflictDoNothing()
    .returning({ id: mailBounces.id });
  return added.length;
}

async function saveState(tx: Tx, settings: MailSettingsRow, values: Partial<typeof mailBounceState.$inferInsert>) {
  const row = { mailbox: mailboxOf(settings), ...values };
  await tx
    .insert(mailBounceState)
    .values({ id: 1, ...row })
    .onConflictDoUpdate({ target: mailBounceState.id, set: row });
}

/** Für den stündlichen Hintergrundjob: neue Hinweise auf unzustellbare Mails; null, solange die Suche nicht eingeschaltet ist */
export async function runDueBounceCheck(now = new Date(), scan = scanMailbox): Promise<{ found: number } | null> {
  const settings = await loadMailSettings();
  if (!settings?.bounceCheck) return null;
  const state = await loadState(settings);
  const position = state?.uidValidity ? { uidValidity: state.uidValidity, lastUid: state.lastUid } : null;
  try {
    const { reports, uidValidity, lastUid } = await scan(settings, position, new Date(now.getTime() - MAX_AGE_MS));
    return await withActor(BOUNCE_ACTOR, async (tx) => {
      const counts: number[] = [];
      for (const { report, receivedAt } of reports) counts.push(await record(tx, report, receivedAt));
      await saveState(tx, settings, { uidValidity, lastUid, checkedAt: now, lastError: null });
      return { found: counts.reduce((sum, count) => sum + count, 0) };
    });
  } catch (error) {
    // Nur Kennungen: Die Antwort eines Mailservers kann Adressen und Teile des Zugangs enthalten, und die Meldung landet im Server-Log
    const lastError = errorCause(error);
    // Nach einem Wechsel des Postfachs gehört der alte Stand nicht zum neuen
    await withActor(BOUNCE_ACTOR, (tx) => saveState(tx, settings, { lastError, ...(state ? {} : { uidValidity: null, lastUid: 0, checkedAt: null }) }));
    throw new MailError(`Der Posteingang ließ sich nicht nach Zustellberichten durchsehen: ${lastError}`);
  }
}
