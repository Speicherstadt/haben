import type { Socket } from "node:net";
import { smtpOptions } from "@speicherstadt/mail/smtp";
import nodemailer from "nodemailer";
import { env } from "../../env.ts";
import { decrypt } from "../../crypto.ts";
import { GesperrtesZiel, zielVerbinden } from "../../ziel.ts";
import { MailError } from "./errors.ts";
import type { MailSettingsRow, MailTransport, Sender } from "./transport.ts";

const CONNECT_MS = 15_000;

/** Zugang der Instanz aus der Umgebung oder der eigene mit dem verschlüsselten Passwort aus `mail_settings.ciphertext`. */
export function smtpAccess(settings: MailSettingsRow) {
  if (settings.managed) {
    const config = env();
    return {
      host: config.HABEN_MAIL_SMTP_HOST!,
      port: config.HABEN_MAIL_SMTP_PORT!,
      security: config.HABEN_MAIL_SMTP_SECURE ? ("tls" as const) : ("starttls" as const),
      user: config.HABEN_MAIL_SMTP_USER!,
      password: config.HABEN_MAIL_SMTP_PASSWORD!,
    };
  }
  const { host, port, secure, username, ciphertext } = settings;
  // Die Tabelle erzwingt das für `smtp` (CHECK mail_settings_transport); die Prüfung ist für die Typen
  if (host === null || port === null || secure === null || username === null || ciphertext === null) throw new MailError("Der SMTP-Zugang ist unvollständig.");
  // TLS von Anfang an oder STARTTLS als Pflicht: ohne gelungenes STARTTLS bricht nodemailer vor der Anmeldung ab
  return {
    host,
    port,
    security: secure ? ("tls" as const) : ("starttls" as const),
    user: username,
    password: new TextDecoder().decode(decrypt(ciphertext)),
  };
}

export function smtpTransport(settings: Sender, ca?: string): MailTransport {
  const access = "system" in settings ? settings.system : smtpAccess(settings);
  return nodemailer.createTransport({
    ...smtpOptions(access, { connectMs: CONNECT_MS, socketMs: 30_000 }),
    ...(ca ? { tls: { ca } } : {}),
    // nodemailer löste den Namen selbst noch einmal auf; TLS und das Zertifikat gelten weiter für `host`
    getSocket: (_options: unknown, callback: (error: Error | null, socket: { connection: Socket } | false) => void) => {
      zielVerbinden(access.host, access.port, CONNECT_MS).then(
        (connection) => callback(null, { connection }),
        (error: Error) => callback(error instanceof GesperrtesZiel ? error : Object.assign(error, { command: "CONN" }), false),
      );
    },
  });
}
