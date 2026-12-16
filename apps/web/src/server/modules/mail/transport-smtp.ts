import { smtpOptions } from "@speicherstadt/mail/smtp";
import nodemailer from "nodemailer";
import { decrypt } from "../../crypto.ts";
import { MailError } from "./errors.ts";
import type { MailSettingsRow, MailTransport } from "./transport.ts";

/** SMTP: jeder Anbieter mit SMTP-Zugang. Das Passwort liegt verschlüsselt in `mail_settings.ciphertext`. */
export function smtpTransport(settings: MailSettingsRow): MailTransport {
  const { host, port, secure, username, ciphertext } = settings;
  // Die Tabelle erzwingt das für `smtp` (CHECK mail_settings_transport); die Prüfung ist für die Typen
  if (host === null || port === null || secure === null || username === null || ciphertext === null) throw new MailError("Der SMTP-Zugang ist unvollständig.");
  // TLS von Anfang an oder STARTTLS als Pflicht: ohne gelungenes STARTTLS bricht nodemailer vor der Anmeldung ab
  const access = {
    host,
    port,
    security: secure ? ("tls" as const) : ("starttls" as const),
    user: username,
    password: new TextDecoder().decode(decrypt(ciphertext)),
  };
  return nodemailer.createTransport(smtpOptions(access, { connectMs: 15_000, socketMs: 30_000 }));
}
