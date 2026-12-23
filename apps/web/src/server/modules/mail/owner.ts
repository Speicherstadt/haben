import { env } from "../../env.ts";
import { localOwnerEmail } from "./recipient.ts";
import { loadMailSettings } from "./settings.ts";

export async function systemRecipient() {
  return env().HABEN_SYSTEM_SMTP_URL && !env().HABEN_MAIL_FROM ? localOwnerEmail() : null;
}

/** Dieselben Vorgaben wie beim Einrichten des eigenen Zugangs. Nur für Mails an den Inhaber, nie für Kundenbelege. */
export async function loadReminderSettings() {
  const settings = await loadMailSettings();
  if (settings) return settings.reminderTo ? settings : null;
  const reminderTo = await systemRecipient();
  return reminderTo ? { reminderTo, remindersEnabled: true, reminderDays: [7, 1], pruefwertMail: true, system: true } : null;
}
