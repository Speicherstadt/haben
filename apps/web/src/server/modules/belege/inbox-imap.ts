import { imapOptions as buildImapOptions, supportsTargeted } from "@speicherstadt/mail/imap";
import { setImmediate as naechsterDurchlauf } from "node:timers/promises";
import { type FetchMessageObject, ImapFlow, type MessageStructureObject } from "imapflow";
import type { schema } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { MAX_MAIL_SIZE } from "../../grenzen.ts";
import { geprueftesLookup, verbindungsfehler } from "../../ziel.ts";
import { errorCause } from "../mail/index.ts";

/** Der IMAP-Teil des Postfachs für Belege: Verbindung, Umschlag und Quelltext einer Mail */

export class InboxError extends UserError {}

type InboxSettings = typeof schema.inboxSettings.$inferSelect;

/** Server und Port bekannter Anbieter, im Formular vorbelegt */
export const IMAP_PRESETS = {
  gmail: { label: "Gmail", host: "imap.gmail.com", port: 993, secure: true },
  gmx: { label: "GMX", host: "imap.gmx.net", port: 993, secure: true },
  webde: { label: "web.de", host: "imap.web.de", port: 993, secure: true },
  posteo: { label: "Posteo", host: "posteo.de", port: 993, secure: true },
  mailbox: { label: "mailbox.org", host: "imap.mailbox.org", port: 993, secure: true },
} as const;

/** Mailtext, kein Anhang, solange er nicht als Anhang markiert ist (wie mailparser mit den Standardoptionen) */
const TEXT_TYPES = ["text/plain", "text/html", "message/delivery-status"];
/** Beiwerk einer Mail, das nie ein Beleg ist: Kalendereinträge, Visitenkarten, Signaturen, Lesebestätigungen */
const ACCOMPANYING_TYPES = [
  "text/calendar",
  "application/ics",
  "text/vcard",
  "text/x-vcard",
  "application/pkcs7-signature",
  "application/x-pkcs7-signature",
  "application/pgp-signature",
  "application/pgp-keys",
  "message/disposition-notification",
  "text/rfc822-headers",
];
export const isAccompanyingType = (type: string) => ACCOMPANYING_TYPES.includes(type);
/**
 * Anhänge, die Haben nicht als Beleg ablegen kann und die oft an gewöhnlichen Mails hängen: Office-Dokumente, Archive und
 * Beiwerk. Alles andere gilt als möglicher Beleg, auch ein PDF mit
 * unpassendem Typ wie `application/download`: Das Format erkennt Haben beim Ablegen am Inhalt.
 */
const NO_RECEIPT_TYPES = new Set([
  "application/msword",
  "application/vnd.ms-excel",
  "application/vnd.ms-powerpoint",
  "application/zip",
  "application/x-zip-compressed",
  "application/vnd.rar",
  "application/x-rar-compressed",
  "application/x-7z-compressed",
  "application/gzip",
  ...ACCOMPANYING_TYPES,
]);
const NO_RECEIPT_PREFIXES = ["application/vnd.openxmlformats-officedocument.", "application/vnd.oasis.opendocument."];

/**
 * Eingebettet, also kein Beleg: Teile mit Content-ID in multipart/related und Bilder „inline“ (Logos, Signaturbilder).
 * Eine Regel für die Struktur vom Server und die geladene Mail, damit beide dieselben Teile überspringen.
 */
export const isEmbedded = (part: { type: string; disposition: string | undefined; related: boolean }) =>
  part.related || (part.disposition === "inline" && part.type.startsWith("image/"));

/**
 * Kann die Mail laut ihrer Struktur einen Beleg enthalten? Nein, wenn kein Teil ein Anhang ist, den der Abruf ablegen würde:
 * Mailtext, eingebettete Bilder und Dateien aus `NO_RECEIPT_TYPES`. Ohne Struktur gilt ja, dann lädt der Abruf die Mail wie
 * bisher; so geht kein Beleg verloren. imapflow liefert Typ und Disposition klein geschrieben.
 */
export function mayCarryReceipt(part: MessageStructureObject | undefined, inRelated = false): boolean {
  if (!part) return true;
  const { type } = part;
  // Eine weitergeleitete Mail ohne innere Struktur kann alles enthalten
  if (type === "message/rfc822" && !part.childNodes?.length) return true;
  if (type.startsWith("multipart/") || type === "message/rfc822") {
    return (part.childNodes ?? []).some((child) => mayCarryReceipt(child, inRelated || type === "multipart/related"));
  }
  // Wie mailparser: ohne Angabe ist Mailtext eingebettet und alles andere ein Anhang
  const disposition = part.disposition ?? (TEXT_TYPES.includes(type) ? "inline" : "attachment");
  if (disposition === "inline" && TEXT_TYPES.includes(type)) return false;
  if (isEmbedded({ type, disposition, related: inRelated && part.id !== undefined })) return false;
  return !NO_RECEIPT_TYPES.has(type) && !NO_RECEIPT_PREFIXES.some((prefix) => type.startsWith(prefix));
}

/** So viele Mails fragt ein FETCH nach Umschlag und Struktur: hält Befehlszeile und Speicher klein, auch bei Tausenden ungelesener Mails */
const ENVELOPE_BATCH = 200;

/** Absender und ob die Mail laut Struktur einen Beleg enthalten kann, gelesen ohne die Mail zu laden */
export interface MailHead {
  uid: number;
  sender: string;
  receiptAttachment: boolean;
  /** Kopfzeile Message-ID, wie der Server sie nennt; fehlt sie, erkennt der Abruf eine schon abgelegte Mail erst nach dem Laden */
  messageId?: string;
}

/** Was ein Abruf braucht; im Test durch ein Postfach im Speicher ersetzt */
export interface InboxConnection {
  unseen(): Promise<number[]>;
  /** Absender und Struktur dieser Mails in Blöcken zu `ENVELOPE_BATCH`, je Block ein Abruf; Mails, die es nicht mehr gibt, fehlen */
  envelopes(uids: number[]): AsyncIterable<MailHead>;
  /**
   * Genauere Prüfung auf einen möglichen Beleg, erst nach der Absenderfreigabe; fehlt sie, gilt `receiptAttachment`. Graph meldet
   * in der Liste nur, ob eine Mail Anhänge hat, und fragt deren Typen hier einzeln nach.
   */
  receipt?(uid: number): Promise<boolean>;
  /** Quelltext der Mail; ist sie größer als MAX_MAIL_SIZE, nur die Kopfzeilen */
  source(uid: number): Promise<{ bytes: Buffer; tooLarge: boolean }>;
  markSeen(uid: number): Promise<void>;
  /** Mail in einen anderen Ordner verschieben (sie verlässt damit den Abrufordner) */
  move(uid: number, folder: string): Promise<void>;
  /** Mail im Postfach endgültig löschen */
  remove(uid: number): Promise<void>;
  close(): Promise<void>;
}

export type Connector = (settings: InboxSettings, password: string, folder: string) => Promise<InboxConnection>;

const toHead = (message: FetchMessageObject): MailHead => ({
  uid: message.uid,
  sender: message.envelope?.from?.[0]?.address ?? "",
  receiptAttachment: mayCarryReceipt(message.bodyStructure),
  messageId: message.envelope?.messageId,
});

/**
 * Je angefragter Mail eine Zeile. Ein Server darf während des FETCH ungefragte Zeilen schicken, etwa wenn eine Mail anderswo
 * gelesen wird, und die Antwort zu einer Mail auf mehrere Zeilen verteilen (RFC 9051, 5.2 und 7.5.2); `fetchAll` reicht alle durch,
 * nur `fetchOne` filtert sie (imapflow #426). Wie dort zählt jede Zeile einer angefragten Mail.
 */
function requestedRows(rows: FetchMessageObject[], uids: number[]): FetchMessageObject[] {
  const requested = new Set(uids);
  const merged = new Map<number, FetchMessageObject>();
  for (const row of rows) {
    if (requested.has(row.uid)) merged.set(row.uid, { ...merged.get(row.uid), ...row });
  }
  return [...merged.values()];
}

/**
 * Umschlag und Struktur eines Blocks in einem FETCH. Scheitert er, fragt der Abruf jede Mail einzeln, bei Bedarf über eine neue
 * Verbindung: imapflow schließt sie, wenn eine Antwort zu groß ist. Eine Mail ohne lesbare Struktur gilt nur nach ihrem Umschlag,
 * eine ohne lesbaren Umschlag bleibt ungelesen liegen; keine der beiden hält die übrigen auf. `cause` macht aus dem Fehler, was
 * davon ins Server-Log darf.
 */
async function envelopeBatch(postfach: Postfach, uids: number[], cause: (error: unknown) => unknown): Promise<MailHead[]> {
  try {
    const client = await postfach.client();
    return requestedRows(await client.fetchAll(uids, { envelope: true, bodyStructure: true }, { uid: true }), uids).map(toHead);
  } catch (error) {
    postfach.pruefeFrist();
    console.warn("Postfach für Belege: Struktur im Block nicht lesbar, jede Mail einzeln", cause(error));
  }
  /** Eine Mail; `null`, wenn der Server sie nicht lesbar liefert. Ist die Verbindung nicht wiederherzustellen, endet der Lauf */
  const einzeln = async (uid: number, bodyStructure: boolean, meldung: string) => {
    const client = await postfach.client();
    return client.fetchOne(String(uid), { envelope: true, ...(bodyStructure ? { bodyStructure } : {}) }, { uid: true }).catch((error: unknown) => {
      postfach.pruefeFrist();
      console.warn(`Postfach für Belege: ${meldung}`, cause(error));
      return null;
    });
  };
  const heads: MailHead[] = [];
  for (const uid of uids) {
    const message =
      (await einzeln(uid, true, `Struktur von Mail ${uid} nicht lesbar, sie wird geladen`)) ??
      (await einzeln(uid, false, `Umschlag von Mail ${uid} nicht lesbar, sie bleibt ungelesen im Postfach`));
    if (message) heads.push(toHead(message));
  }
  return heads;
}

/**
 * Gezielt löschen kann der Server nur mit UIDPLUS (UID EXPUNGE), verschieben auch mit MOVE.
 * Ohne das löscht EXPUNGE jede als \Deleted markierte Mail im Ordner, auch die anderer Mailprogramme (RFC 4315, 2.1).
 */
export function unterstuetzt(capabilities: Map<string, unknown>, afterFetch: InboxSettings["afterFetch"]): void {
  if (afterFetch === "delete" && !supportsTargeted(capabilities, "delete")) {
    throw new InboxError(
      "Der Server unterstützt kein gezieltes Löschen (UIDPLUS); Haben würde sonst auch Mails anderer Programme löschen. Bitte „Als gelesen markieren“ wählen.",
    );
  }
  if (afterFetch === "move" && !supportsTargeted(capabilities, "move")) {
    throw new InboxError(
      "Der Server unterstützt weder MOVE noch UIDPLUS; ein Verschieben könnte auch Mails anderer Programme löschen. Bitte „Als gelesen markieren“ wählen.",
    );
  }
}

/**
 * Verbindungsoptionen für imapflow. Ohne `secure` (Port 143) muss STARTTLS gelingen: imapflow nutzt es sonst nur, wenn
 * der Server es anbietet, und meldet sich andernfalls im Klartext an. Wer auf dem Netzweg „STARTTLS“ aus der Antwort
 * des Servers streicht, läse dann das Postfachpasswort mit.
 */
export function imapOptions(settings: { host: string; port: number; secure: boolean; username: string }, password: string) {
  const security = settings.secure ? ("tls" as const) : ("starttls" as const);
  return buildImapOptions({ host: settings.host, port: settings.port, security, user: settings.username, password });
}

/** So lange darf ein Abruf eines Ordners höchstens dauern. Die Frist für Untätigkeit beginnt mit jeder Zeile des Servers neu */
const GESAMTFRIST_MS = 15 * 60_000;

/** Der geöffnete Ordner, auch über eine neue Verbindung hinweg */
interface Postfach {
  /** Die Verbindung; ist sie abgerissen, eine neue */
  client(): Promise<ImapFlow>;
  /** Wirft, sobald die Gesamtfrist abgelaufen ist */
  pruefeFrist(): void;
  schliessen(): Promise<void>;
}

interface Verbindung {
  client: ImapFlow;
  lock: Awaited<ReturnType<ImapFlow["getMailboxLock"]>>;
}

/** Öffnet den Ordner. `angelegt` bekommt den Client schon vor dem Verbinden, damit die Gesamtfrist auch dieses beendet */
async function ordnerOeffnen(
  settings: InboxSettings,
  options: ConstructorParameters<typeof ImapFlow>[0],
  folder: string,
  angelegt: (client: ImapFlow) => void,
) {
  const client = new ImapFlow(options);
  // Reißt die Verbindung ab, meldet es der laufende Befehl; ohne Empfänger beendete das Ereignis den Prozess
  client.on("error", () => {});
  angelegt(client);
  await client.connect().catch((error: unknown) => Promise.reject(verbindungsfehler(error)));
  try {
    unterstuetzt(client.capabilities, settings.afterFetch);
    return { client, lock: await client.getMailboxLock(folder) };
  } catch (error) {
    // Vor der ersten Mail abbrechen, z. B. weil es den Ordner nicht gibt, und die Verbindung nicht offen lassen
    await client.logout().catch(() => {});
    throw error;
  }
}

async function postfachOeffnen(
  settings: InboxSettings,
  options: ConstructorParameters<typeof ImapFlow>[0],
  folder: string,
  gesamtfrist: number,
): Promise<Postfach> {
  const stand: { client?: ImapFlow; offen?: Verbindung; abgelaufen: boolean } = { abgelaufen: false };
  const frist = setTimeout(() => {
    stand.abgelaufen = true;
    stand.client?.close();
  }, gesamtfrist);
  const pruefeFrist = () => {
    if (stand.abgelaufen) throw new InboxError("Der Abruf des Postfachs hat zu lange gedauert und wurde abgebrochen.");
  };
  const verbinden = async () => {
    try {
      stand.offen = await ordnerOeffnen(settings, options, folder, (client) => {
        stand.client = client;
      });
    } catch (error) {
      pruefeFrist();
      throw error;
    }
    pruefeFrist();
    return stand.offen;
  };
  // Die Frist gilt auch für das Abmelden. Scheitert es, ist schon alles erledigt; ein Abbruch steht am Befehl davor
  const schliessen = async () => {
    stand.offen?.lock.release();
    if (stand.client?.usable) await stand.client.logout().catch(() => {});
    clearTimeout(frist);
  };
  try {
    const { client } = await verbinden();
    const gueltig = kennung(client);
    return {
      client: async () => {
        // Nach einem Fehler schließt imapflow die Verbindung erst im nächsten Durchlauf
        await naechsterDurchlauf();
        pruefeFrist();
        if (stand.offen?.client.usable) return stand.offen.client;
        const neu = await verbinden();
        // Hat der Server die Nummern neu vergeben, stehen sie für andere Mails (RFC 9051, 2.3.1.1)
        if (kennung(neu.client) !== gueltig) throw new InboxError("Der Mailserver hat die Mails des Ordners neu nummeriert. Der nächste Abruf holt sie.");
        return neu.client;
      },
      pruefeFrist,
      schliessen,
    };
  } catch (error) {
    clearTimeout(frist);
    throw error;
  }
}

const kennung = (client: ImapFlow) => (client.mailbox ? client.mailbox.uidValidity : undefined);

export async function imapConnect(
  settings: InboxSettings,
  password: string,
  folder: string,
  ca?: string,
  gesamtfrist = GESAMTFRIST_MS,
): Promise<InboxConnection> {
  const { host, port, secure, username } = settings;
  // Die Tabelle erzwingt das für `imap` (CHECK inbox_settings_transport); die Prüfung ist für die Typen
  if (host === null || port === null || secure === null) throw new InboxError("Der IMAP-Zugang ist unvollständig.");
  const options = {
    ...imapOptions({ host, port, secure, username }, password),
    tls: { lookup: await geprueftesLookup(host), ...(ca ? { ca } : {}) },
  };
  const postfach = await postfachOeffnen(settings, options, folder, gesamtfrist);
  /** Ein Befehl an den Server; endet er, weil die Gesamtfrist abgelaufen ist, sagt der Fehler das */
  const befehl = async <T>(ausfuehren: (client: ImapFlow) => Promise<T>): Promise<T> => {
    const client = await postfach.client();
    return ausfuehren(client).catch((error: unknown) => {
      postfach.pruefeFrist();
      throw error;
    });
  };
  // Beim Zugang der Instanz nur Kennungen, wie bei jedem anderen Fehler des Abrufs
  const cause = (error: unknown) => (settings.transport === "instance" ? errorCause(error) : error);
  return {
    unseen: async () => {
      const found = await befehl((client) => client.search({ seen: false }, { uid: true }));
      return (found || []).sort((a, b) => a - b);
    },
    envelopes: async function* (uids) {
      for (let start = 0; start < uids.length; start += ENVELOPE_BATCH) {
        // Erst der ganze Block, dann die Mails: Solange ein FETCH läuft, nimmt imapflow keinen anderen Befehl an
        yield* await envelopeBatch(postfach, uids.slice(start, start + ENVELOPE_BATCH), cause);
      }
    },
    source: async (uid) => {
      // Erst die Größe, damit eine riesige Mail gar nicht erst in den Speicher kommt
      const head = await befehl((client) => client.fetchOne(String(uid), { size: true, headers: true }, { uid: true }));
      if (head && head.size !== undefined && head.size > MAX_MAIL_SIZE && head.headers) {
        return { bytes: Buffer.concat([head.headers, Buffer.from("\r\n")]), tooLarge: true };
      }
      const message = await befehl((client) => client.fetchOne(String(uid), { source: true }, { uid: true }));
      // biome-ignore lint/complexity/useOptionalChain: fetchOne liefert auch false, ?. prüft nur auf null und undefined
      if (!message || !message.source) throw new InboxError(`Mail ${uid} ließ sich nicht laden.`);
      return { bytes: message.source, tooLarge: false };
    },
    markSeen: async (uid) => {
      await befehl((client) => client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true }));
    },
    move: async (uid, destination) => {
      const moved = await befehl((client) => client.messageMove(String(uid), destination, { uid: true }));
      if (!moved) throw new InboxError(`Mail ${uid} ließ sich nicht nach „${destination}“ verschieben; der Ordner muss im Postfach bestehen.`);
    },
    remove: async (uid) => {
      if (!(await befehl((client) => client.messageDelete(String(uid), { uid: true })))) throw new InboxError(`Mail ${uid} ließ sich nicht löschen.`);
    },
    close: postfach.schliessen,
  };
}
