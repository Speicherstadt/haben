import { ImapFlow } from "imapflow";
import { smtpAccess } from "./transport-smtp.ts";
import { decrypt } from "../../crypto.ts";
import { geprueftesLookup, verbindungsfehler } from "../../ziel.ts";
import { MailError } from "./errors.ts";
import type { MailSettingsRow } from "./transport.ts";

/** Port 993: TLS ab Verbindungsaufbau, so kommt das Passwort nie im Klartext über die Leitung */
export const IMAP_PORT = 993;

/** IMAP-Server: eingetragen, sonst der SMTP-Server mit „imap.“ statt „smtp.“ (smtp.example.de → imap.example.de) */
export function imapHostFor(settings: Pick<MailSettingsRow, "imapHost" | "host">): string {
  if (settings.imapHost) return settings.imapHost;
  const host = settings.host ?? "";
  return host.toLowerCase().startsWith("smtp.") ? `imap.${host.slice(5)}` : host;
}

/**
 * Noch nicht verbundener Zugang zum Postfach, über das Haben sendet, mit denselben Anmeldedaten wie bei SMTP. Verbunden wird nur
 * mit der geprüften Adresse des Servers (server/ziel.ts); wirft bei einer gesperrten.
 */
export async function imapClient(settings: MailSettingsRow): Promise<ImapFlow> {
  const access = settings.managed ? smtpAccess(settings) : null;
  const host = imapHostFor(access ? { host: access.host, imapHost: "" } : settings);
  const client = new ImapFlow({
    host,
    port: IMAP_PORT,
    secure: true,
    auth: access
      ? { user: access.user, pass: access.password }
      : { user: settings.username ?? "", pass: new TextDecoder().decode(decrypt(settings.ciphertext!)) },
    logger: false,
    tls: { lookup: await geprueftesLookup(host) },
    // wie beim SMTP-Zugang (transport-smtp.ts): ein nicht erreichbarer Server hält den Versand nicht lange auf
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 60_000,
  });
  // Bricht die Verbindung nach connect() ab (etwa Socket timeout im APPEND), meldet imapflow das als Ereignis „error“
  // und lässt den laufenden Befehl scheitern; ohne Listener würfe emit() außerhalb jeder Promise und beendete den Server
  client.on("error", () => {});
  return client;
}

/** Verbinden und anmelden; war keine Adresse des Servers erreichbar, nennt der Fehler den Grund der letzten */
export const connectImap = (client: ImapFlow): Promise<void> => client.connect().catch((error: unknown) => Promise.reject(verbindungsfehler(error)));

/** Frist für einen ganzen Lauf, von der Anmeldung bis zur Abmeldung */
export const withDeadline = <T>(client: ImapFlow, ms: number, run: () => Promise<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new MailError("Der Mailserver hat zu lange gebraucht."));
      client.close();
    }, ms);
    void run()
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
