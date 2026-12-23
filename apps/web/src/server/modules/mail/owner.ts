import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db/index.ts";
import { env } from "../../env.ts";
import { loadMailSettings } from "./settings.ts";

/**
 * Nur das ungesperrte lokale Inhaberkonto ist eindeutig. SSO kennt mehrere Inhaber und die gespeicherte
 * Adresse folgt Änderungen beim Anbieter nicht (oidc.ts, overrideUserInfo). Auch dort keine lokale Rolle nutzen.
 */
export async function systemRecipient() {
  const { HABEN_SYSTEM_SMTP_URL, OIDC_ONLY } = env();
  if (!HABEN_SYSTEM_SMTP_URL || OIDC_ONLY) return null;
  const [owner] = await db
    .select({ email: schema.user.email })
    .from(schema.user)
    .where(and(eq(schema.user.role, "inhaber"), isNull(schema.user.lockedAt)));
  return z.email().safeParse(owner?.email).data ?? null;
}

/** Dieselben Vorgaben wie beim Einrichten des eigenen Zugangs. Nur für Mails an den Inhaber, nie für Kundenbelege. */
export async function loadReminderSettings() {
  const settings = await loadMailSettings();
  if (settings) return settings;
  const reminderTo = await systemRecipient();
  return reminderTo ? { reminderTo, remindersEnabled: true, reminderDays: [7, 1], pruefwertMail: true, system: true } : null;
}
