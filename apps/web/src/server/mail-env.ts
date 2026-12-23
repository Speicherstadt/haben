import { smtpAccessFromUrl } from "@speicherstadt/mail/smtp";
import { z } from "zod";

/** Nur SMTP mit verpflichtendem STARTTLS oder direktem TLS. Auch bei einer kaputten URL bleibt das Passwort aus der Meldung. */
export const systemSmtpUrl = z
  .string()
  .transform((value, ctx) => {
    try {
      const url = new URL(value);
      const access = smtpAccessFromUrl(value);
      if (
        access.host &&
        url.port !== "0" &&
        access.security !== "none" &&
        !url.search &&
        !url.hash &&
        (!url.pathname || url.pathname === "/") &&
        !/\s/.test(value) &&
        Boolean(url.username) === Boolean(url.password)
      )
        return access;
    } catch {
      // Nicht den Fehler des URL-Parsers weitergeben: Er enthält die Eingabe.
    }
    ctx.addIssue({ code: "custom", message: "SMTP-Adresse mit smtp:// oder smtps:// und ohne Pfad oder Parameter angeben." });
    return z.NEVER;
  })
  .optional()
  .meta({ ebene: "betreiber", geheim: true, description: "SMTP-Zugang für Mails an den Inhaber. Nur zusammen mit HABEN_SYSTEM_MAIL_FROM." });
