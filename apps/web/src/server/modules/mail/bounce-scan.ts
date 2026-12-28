import type { ImapFlow } from "imapflow";
import { decodePart, type DeliveryReport, isDeliveryReport, ORIGINAL_PART, readDeliveryReport, STATUS_PART } from "./delivery-report.ts";
import { errorCause, logFailure } from "./error-cause.ts";
import { MailError } from "./errors.ts";

/*
 * Durchsicht des Posteingangs nach Zustellberichten (#4222). Der Ordner ist nur zum Lesen geöffnet (EXAMINE, RFC 9051, 6.3.3), und imapflow
 * fragt mit BODY.PEEK: Keine Mail ändert sich, auch nicht ihr Lesestatus. Von jeder Mail liest Haben die Kopfzeile Content-Type, nur von
 * Zustellberichten mehr. Wer der Adresse schreibt, bestimmt Zahl und Größe der Mails, deshalb die Grenzen: Mehr Mails und Berichte
 * nimmt der nächste Lauf. Scheitert einer, bleibt der Stand, und der nächste beginnt an derselben Stelle.
 */

/** So viele Mails sieht ein Lauf an, je FETCH ein Block davon */
export const MAX_MAILS = 5000;
export const BLOCK = 200;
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

/** Kennungen eines Servers, der gerade nicht kann (RFC 9051, 7.1) oder drosselt */
const TEMPORARY: unknown[] = ["UNAVAILABLE", "INUSE", "LIMIT", "THROTTLED", "ETHROTTLE"];

/** Ob es an der Mail liegen kann und nicht an der Verbindung oder am Server */
function isUnreadable(client: ImapFlow, error: unknown): boolean {
  // Beim FETCH reicht imapflow die Antwort zerlegt weiter, statt `serverResponseCode` zu setzen: „NO [UNAVAILABLE] …“
  const { code, response } = error as { code?: string; response?: { attributes?: { section?: { value?: unknown }[] }[] } };
  return client.usable && !TEMPORARY.includes(code) && !TEMPORARY.includes(response?.attributes?.[0]?.section?.[0]?.value);
}

/**
 * Liest nacheinander und übergeht, was der Server nicht herausgibt. Gibt er gar nichts davon heraus, liegt es an ihm, denn eine Kennung
 * muss er nicht nennen: Der Lauf scheitert, und der nächste versucht es noch einmal.
 */
async function readable<T>(client: ImapFlow, reads: (() => Promise<T>)[]): Promise<T[]> {
  const results: T[] = [];
  const errors: unknown[] = [];
  for (const read of reads) {
    try {
      results.push(await read());
    } catch (error) {
      if (!isUnreadable(client, error)) throw error;
      errors.push(error);
    }
  }
  if (errors.length > 0 && results.length === 0) throw errors[0];
  for (const error of errors) logFailure("Mail beim Suchen nach Zustellberichten nicht lesbar", errorCause(error));
  return results;
}

/** Nummern der Zustellberichte in diesem Block; mehr als die Nummer merkt sich Haben nicht */
async function findReports(client: ImapFlow, block: number[]): Promise<number[]> {
  const found = new Set<number>();
  for await (const row of client.fetch(block, { headers: ["Content-Type"] }, { uid: true })) {
    // Ein Server darf ungefragt Zeilen zu anderen Mails schicken (RFC 9051, 7.5.2)
    if (block.includes(row.uid) && isDeliveryReport(row.headers?.toString("latin1") ?? "")) found.add(row.uid);
  }
  return [...found];
}

/** Wie `findReports`; lehnt der Server den Block ab, sucht Haben durch Halbieren die Mail, an der es liegt, und übergeht nur sie */
async function findReadableReports(client: ImapFlow, block: number[]): Promise<number[]> {
  try {
    return await findReports(client, block);
  } catch (error) {
    if (block.length === 1 || !isUnreadable(client, error)) throw error;
    const half = Math.ceil(block.length / 2);
    const halves = [block.slice(0, half), block.slice(half)];
    return (
      await readable(
        client,
        halves.map((part) => () => findReadableReports(client, part)),
      )
    ).flat();
  }
}

async function reportUids(client: ImapFlow, uids: number[]): Promise<number[]> {
  const blocks = Array.from({ length: Math.ceil(uids.length / BLOCK) }, (_, i) => uids.slice(i * BLOCK, (i + 1) * BLOCK));
  const found: number[] = [];
  for (const block of blocks) found.push(...(await findReadableReports(client, block)));
  return found.sort((a, b) => a - b);
}

/** Wann die Mail ankam; ein Server kann auch Unlesbares schicken */
function arrivalOf(internalDate: Date | string | undefined): Date {
  const date = new Date(internalDate ?? Number.NaN);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

/**
 * Ein Bericht, von dem Haben nur Status und Kopf der ursprünglichen Mail lädt; null, wenn er nichts Verwertbares enthält. Die Kodierung
 * steht in den Kopfzeilen des Teils, so gilt die Obergrenze für alles, was Haben lädt.
 */
async function loadReport(client: ImapFlow, uid: number): Promise<BounceScan["reports"][number] | null> {
  const keys = [STATUS_PART, ORIGINAL_PART].flatMap((part) => [`${part}.MIME`, part]);
  const bodyParts = keys.map((key) => ({ key, start: 0, maxLength: MAX_PART_SIZE }));
  const message = await client.fetchOne(String(uid), { internalDate: true, bodyParts }, { uid: true });
  if (!message) return null;
  const content = (key: string) => message.bodyParts?.get(key.toLowerCase())?.subarray(0, MAX_PART_SIZE) ?? Buffer.alloc(0);
  const text = (part: string) => decodePart(content(part), content(`${part}.MIME`).toString("latin1"));
  const report = readDeliveryReport(text(STATUS_PART), text(ORIGINAL_PART));
  return report && { report, receivedAt: arrivalOf(message.internalDate) };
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
    const loaded = await readable(
      client,
      candidates.slice(0, MAX_REPORTS).map((uid) => () => loadReport(client, uid)),
    );
    return { uidValidity, lastUid: next ? next - 1 : (uids.at(-1) ?? after), reports: loaded.filter((report) => report !== null) };
  } finally {
    lock.release();
  }
}
