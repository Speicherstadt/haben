import type { ImapFlow } from "imapflow";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import { errorCause, logFailure } from "./error-cause.ts";
import { MailError } from "./errors.ts";
import { connectImap, imapClient } from "./imap-client.ts";
import type { MailSettingsRow, OutgoingMail } from "./transport.ts";

/*
 * Ablage gesendeter Mails im eigenen Postfach (#2326): Beim Versand über SMTP landet sonst nichts in „Gesendet“. Haben
 * legt dieselbe Nachricht, die per SMTP hinausging, per IMAP APPEND (RFC 9051, 6.3.12) als gelesen im eingestellten
 * Ordner ab. Microsoft 365 legt selbst ab (saveToSentItems in graph/message.ts). Die Ablage ist Nebensache: Scheitert
 * sie, bleibt der Versand erfolgreich, und der Grund steht im Versandprotokoll.
 */

/** Hinweis bei einem vorgegebenen Zugang, dessen Fehler nur im Server-Log stehen */
export const CHECK_INSTANCE = "Bitte die Konfiguration der Instanz prüfen. Details stehen im Server-Log.";

/** Was die Ablage braucht; im Test durch ein Postfach im Speicher ersetzt */
export interface SentFolder {
  /** Nachricht als gelesen in den Ordner legen; den Ordner anlegen, wenn es ihn nicht gibt */
  append(folder: string, raw: Buffer): Promise<void>;
}

/**
 * Die fertige Nachricht (RFC 5322) und ihr Umschlag, damit per SMTP und in den Ordner dieselben Bytes gehen. Dafür baut
 * Haben sie mit demselben MailComposer, den nodemailer beim Versand nutzt; die Blindkopie steht wie dort nur im Umschlag.
 */
export async function zusammensetzen(mail: OutgoingMail): Promise<{ raw: Buffer; envelope: { from: string; to: string[] } }> {
  const node = new MailComposer(mail).compile();
  const raw = await node.build();
  // Umschlag wie nodemailer ihn beim Versand bildet: Absender und alle Empfänger samt Blindkopie
  const { from, to } = node.getEnvelope();
  return { raw, envelope: { from: from || mail.from.address, to } };
}

/** So lange darf die Ablage höchstens dauern. Die Frist für Untätigkeit beginnt mit jeder Zeile des Servers neu */
const GESAMTFRIST_MS = 2 * 60_000;

/** Schließt nach der Gesamtfrist die Verbindung; der laufende Befehl scheitert dann, und der Fehler nennt die Frist */
async function mitGesamtfrist(client: ImapFlow, ablauf: () => Promise<void>): Promise<void> {
  const stand = { abgelaufen: false };
  const frist = setTimeout(() => {
    stand.abgelaufen = true;
    client.close();
  }, GESAMTFRIST_MS);
  try {
    await ablauf();
  } catch (error) {
    throw stand.abgelaufen ? new MailError("Die Ablage hat zu lange gedauert und wurde abgebrochen.") : error;
  } finally {
    clearTimeout(frist);
  }
}

async function anhaengen(client: ImapFlow, folder: string, raw: Buffer): Promise<void> {
  await connectImap(client);
  try {
    // imapflow setzt in mailboxCreate und append das Präfix des Namensraums davor (etwa „INBOX.“), list() nennt es mit
    const praefix = client.namespace?.prefix ?? "";
    const vorhanden = (await client.list()).some((box) => box.path === folder || box.path === praefix + folder);
    if (!vorhanden) await client.mailboxCreate(folder);
    const ergebnis = await client.append(folder, raw, ["\\Seen"]);
    if (!ergebnis) throw new MailError(`Der Server hat die Mail nicht in „${folder}“ angenommen.`);
  } finally {
    await client.logout().catch(() => {});
  }
}

function imapSentFolder(settings: MailSettingsRow): SentFolder {
  return {
    append: async (folder, raw) => {
      const client = await imapClient(settings);
      await mitGesamtfrist(client, () => anhaengen(client, folder, raw));
    },
  };
}

/** Austauschbar für Tests */
let sentFolderFactory = (settings: MailSettingsRow): SentFolder => imapSentFolder(settings);

export function setSentFolderForTests(factory: typeof sentFolderFactory | null): void {
  sentFolderFactory = factory ?? imapSentFolder;
}

/** Legt die gesendete Nachricht ab; liefert den Grund, wenn es nicht ging, sonst null. Wirft nie. */
export async function ablegen(settings: MailSettingsRow, raw: Buffer): Promise<string | null> {
  try {
    await sentFolderFactory(settings).append(settings.sentFolder, raw);
    return null;
  } catch (error) {
    if (settings.managed) {
      logFailure("Ablage mit dem E-Mail-Zugang der Instanz", errorCause(error));
      return `Nicht abgelegt. ${CHECK_INSTANCE}`;
    }
    const grund = (error as { responseText?: string }).responseText || (error instanceof Error ? error.message : String(error));
    return `Nicht in „${settings.sentFolder}“ abgelegt: ${grund}`;
  }
}
