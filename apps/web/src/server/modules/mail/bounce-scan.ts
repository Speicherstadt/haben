import type { ImapFlow } from "imapflow";
import { decodePart, type DeliveryReport, isDeliveryReport, ORIGINAL_PART, readDeliveryReport, STATUS_PART } from "./delivery-report.ts";
import { errorCause, logFailure } from "./error-cause.ts";
import { MailError } from "./errors.ts";

/*
 * Durchsicht des Posteingangs nach Zustellberichten (#4222). Der Ordner ist nur zum Lesen geöffnet (EXAMINE, RFC 9051, 6.3.3), und imapflow
 * fragt mit BODY.PEEK: Keine Mail ändert sich, auch nicht ihr Lesestatus. Von jeder Mail liest Haben die Kopfzeile Content-Type, nur von
 * Zustellberichten mehr. Wer der Adresse schreibt, bestimmt Zahl und Größe der Mails, deshalb die Grenzen; was nicht mehr in einen
 * Lauf passt, nimmt der nächste.
 */

/** So viele Mails sieht ein Lauf an, je FETCH ein Block davon */
const MAX_MAILS = 5000;
const BLOCK = 200;
/** So viele Berichte liest ein Lauf */
export const MAX_REPORTS = 100;
/** So viel liest Haben je Teil: Kopfzeilen und Status sind wenige KB groß, der Anhang der ursprünglichen Mail ist unwichtig */
const MAX_PART_SIZE = 64 * 1024;

/** Bis wohin ein früherer Lauf den Posteingang durchgesehen hat */
export interface ScanPosition {
  uidValidity: number;
  lastUid: number;
}

export interface BounceScan extends ScanPosition {
  reports: { report: DeliveryReport; receivedAt: Date }[];
}

/** Nummern der Zustellberichte unter diesen Mails */
async function reportUids(client: ImapFlow, uids: number[]): Promise<number[]> {
  const blocks = Array.from({ length: Math.ceil(uids.length / BLOCK) }, (_, i) => uids.slice(i * BLOCK, (i + 1) * BLOCK));
  const found: number[] = [];
  for (const block of blocks) {
    const rows = await client.fetchAll(block, { headers: ["Content-Type"] }, { uid: true });
    // Ein Server darf ungefragt Zeilen zu anderen Mails schicken (RFC 9051, 7.5.2)
    found.push(...rows.filter((row) => block.includes(row.uid) && isDeliveryReport(row.headers?.toString("latin1") ?? "")).map((row) => row.uid));
  }
  return found.sort((a, b) => a - b);
}

/** Ein Bericht, von dem Haben nur Status und Kopf der ursprünglichen Mail lädt; null, wenn er nichts Verwertbares enthält */
async function loadReport(client: ImapFlow, uid: number): Promise<BounceScan["reports"][number] | null> {
  const parts = [STATUS_PART, ORIGINAL_PART].map((key) => ({ key, start: 0, maxLength: MAX_PART_SIZE }));
  const message = await client.fetchOne(String(uid), { internalDate: true, bodyStructure: true, bodyParts: parts }, { uid: true });
  if (!message) return null;
  const text = (key: string) => {
    const content = message.bodyParts?.get(key)?.subarray(0, MAX_PART_SIZE);
    return content ? decodePart(content, message.bodyStructure?.childNodes?.[Number(key) - 1]?.encoding) : "";
  };
  const report = readDeliveryReport(text(STATUS_PART), text(ORIGINAL_PART));
  return report && { report, receivedAt: new Date(message.internalDate ?? Date.now()) };
}

/** Ein Bericht, den der Server nicht herausgibt, hält die übrigen nicht auf; ist die Verbindung weg, scheitert der Lauf */
async function loadOrSkip(client: ImapFlow, uid: number) {
  try {
    return await loadReport(client, uid);
  } catch (error) {
    if (!client.usable) throw error;
    logFailure("Zustellbericht nicht lesbar", errorCause(error));
    return null;
  }
}

/** Neue Zustellberichte seit dem letzten Lauf, höchstens so alt wie `since`; nummeriert der Server neu, ab dort von vorn */
export async function scanForBounces(client: ImapFlow, position: ScanPosition | null, since: Date): Promise<BounceScan> {
  const lock = await client.getMailboxLock("INBOX", { readOnly: true });
  try {
    if (!client.mailbox) throw new MailError("Der Posteingang ließ sich nicht öffnen.");
    const uidValidity = Number(client.mailbox.uidValidity);
    const after = position?.uidValidity === uidValidity ? position.lastUid : 0;
    const found = await client.search({ uid: `${after + 1}:*`, since }, { uid: true });
    if (!found) throw new MailError("Der Mailserver hat die Suche im Posteingang abgelehnt.");
    // „n:*“ trifft immer auch die letzte Mail, selbst mit kleinerer Nummer (RFC 9051, 9: seq-range)
    const uids = found
      .filter((uid) => uid > after)
      .sort((a, b) => a - b)
      .slice(0, MAX_MAILS);
    const candidates = await reportUids(client, uids);
    const next = candidates[MAX_REPORTS];
    const reports: BounceScan["reports"] = [];
    for (const uid of candidates.slice(0, MAX_REPORTS)) {
      const report = await loadOrSkip(client, uid);
      if (report) reports.push(report);
    }
    return { uidValidity, lastUid: next ? next - 1 : (uids.at(-1) ?? after), reports };
  } finally {
    lock.release();
  }
}
