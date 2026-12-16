import { and, count, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { auth } from "./auth.ts";
import { withActor } from "./db/actor.ts";
import { schema, type Tx } from "./db/index.ts";
import { UserError, userMessage } from "./errors.ts";
import { NUR_PASSKEY_ERST_ANMELDEN, PASSKEYS_NUR_PASSKEY } from "../lib/passwort.ts";
import { sitzungMitPasskey } from "./anmeldung.ts";

/*
 * „Nur mit Passkey anmelden“ (#2280) für das eigene Konto, Inhaber wie Steuerberatung. Wie der Passwortwechsel ein
 * eigener Pfad neben Better Auth: Server Functions der Steuerberatung dürfen nichts schreiben (middleware.ts). Die
 * Anmeldung selbst lehnt der Hook in auth.ts ab, die Mindestzahl beim Entfernen hält der Trigger passkey_minimum (0376).
 */

export const PASSWORD_LOGIN_PATH = "/api/auth/password-login";

const body = z.object({ nurPasskey: z.boolean() });

/**
 * Schaltet die Passwort-Anmeldung eines Kontos ab oder wieder an. Die Zeile des Kontos ist gesperrt, damit Einschalten
 * und das gleichzeitige Entfernen eines Passkeys nacheinander zählen. Einschalten geht nur aus einer per Passkey eröffneten
 * Sitzung (`mitPasskey`) und beendet alle Sitzungen des Kontos.
 */
export async function setPasswordLogin(tx: Tx, userId: string, nurPasskey: boolean, mitPasskey = false): Promise<void> {
  await tx.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, userId)).for("update");
  if (!nurPasskey) {
    await tx.update(schema.user).set({ passwordLoginDisabledAt: null }).where(eq(schema.user.id, userId));
    return;
  }
  const [passkeys] = await tx.select({ n: count() }).from(schema.passkey).where(eq(schema.passkey.userId, userId));
  if ((passkeys?.n ?? 0) < PASSKEYS_NUR_PASSKEY) {
    throw new UserError("Lege zuerst mindestens zwei Passkeys an, damit dich ein verlorenes Gerät nicht aussperrt.");
  }
  // Ein Passkey muss an dieser Domain gehen: Nach einem Umzug zählen alte, hier unbrauchbare mit (#2280)
  if (!mitPasskey) throw new UserError(NUR_PASSKEY_ERST_ANMELDEN);
  await tx
    .update(schema.user)
    .set({ passwordLoginDisabledAt: new Date() })
    .where(and(eq(schema.user.id, userId), isNull(schema.user.passwordLoginDisabledAt)));
  await tx.delete(schema.session).where(eq(schema.session.userId, userId));
}

/** POST auf PASSWORD_LOGIN_PATH mit `{ nurPasskey }`, nur im Standardmodus (auth.ts), Akteur ist das Konto selbst */
export async function passwordLoginRequest(authentication: ReturnType<typeof auth>, request: Request): Promise<Response> {
  const current = await authentication.api.getSession({ headers: request.headers, query: { disableCookieCache: true, disableRefresh: true } });
  if (!current) return Response.json({ message: "Bitte erneut anmelden." }, { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ message: "Ungültige Anfrage." }, { status: 400 });
  try {
    const mitPasskey = sitzungMitPasskey(current.session);
    await withActor(current.user.id, (tx) => setPasswordLogin(tx, current.user.id, parsed.data.nurPasskey, mitPasskey));
  } catch (error) {
    if (error instanceof UserError) return Response.json({ message: error.message }, { status: 400 });
    throw error;
  }
  return Response.json({ nurPasskey: parsed.data.nurPasskey }, { headers: { "cache-control": "no-store" } });
}

/** Entfernen eines Passkeys: Lehnt der Trigger ab, weil zu wenige blieben, geht seine Meldung an den Browser statt eines 503 */
export async function passkeyMinimumResponse(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    const message = userMessage(error);
    if (message) return Response.json({ code: "PASSKEY_MINIMUM", message }, { status: 400 });
    throw error;
  }
}
