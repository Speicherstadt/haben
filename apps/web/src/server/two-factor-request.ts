import { createHmac } from "node:crypto";
import { APIError, type GenericEndpointContext } from "better-auth";
import { getSessionFromCtx } from "better-auth/api";
import { eq, sql } from "drizzle-orm";
import type { auth } from "./auth.ts";
import { runTwoFactor, twoFactorRequest, type TwoFactorRequest } from "./auth-transaction.ts";
import { withActor } from "./db/actor.ts";
import { schema } from "./db/index.ts";
import { env } from "./env.ts";

const forbidden = () => new APIError("FORBIDDEN", { message: "Dieser Weg zur Zwei-Faktor-Anmeldung ist nicht freigegeben." });

/** Alle Änderungen an einem Authenticator werden für dieses Konto nacheinander geprüft und protokolliert. */
export async function prepareTwoFactor(ctx: GenericEndpointContext): Promise<void> {
  if (!ctx.path?.startsWith("/two-factor/")) return;
  const state = twoFactorRequest();
  if (!state || ctx.body?.trustDevice || ctx.body?.disableSession || ctx.body?.method === "otp") throw forbidden();
  const current = await getSessionFromCtx(ctx, { disableCookieCache: true, disableRefresh: true });
  let userId = current?.user.id;
  if (!userId) {
    // Der signierte, kurzlebige Verweis stammt erst aus der geprüften Passwort-Anmeldung.
    // Cookie-Name und Ablauf: better-auth 1.7.20, plugins/two-factor/verify-two-factor.ts.
    const cookie = ctx.context.createAuthCookie("two_factor");
    const identifier = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
    if (identifier) userId = (await ctx.context.internalAdapter.findVerificationValue(identifier))?.value;
  }
  if (!userId) return; // Das Plugin meldet den fehlenden oder abgelaufenen Anmeldeversuch.
  const [user] = await state.tx.select().from(schema.user).where(eq(schema.user.id, userId)).for("update");
  if (!user || user.lockedAt || !user.role) throw new APIError("UNAUTHORIZED", { message: "Dieser Zugang ist gesperrt." });
  state.userId = user.id;
  state.wasEnabled = user.twoFactorEnabled;
  await state.tx.execute(sql`select set_config('haben.actor', ${user.id}, true)`);
  if (ctx.path !== "/two-factor/verify-totp" || typeof ctx.body?.code !== "string") return;
  state.totpHash = createHmac("sha256", env().BETTER_AUTH_SECRET).update(`${user.id}:${ctx.body.code}`).digest("hex");
  const [factor] = await state.tx.select().from(schema.twoFactor).where(eq(schema.twoFactor.userId, user.id));
  // Better Auth akzeptiert die vorige, aktuelle und nächste 30-Sekunden-Periode. Ein Code darf darin nur einmal gelten
  // (RFC 6238, Abschnitt 5.2). Die Kontosperre oben verhindert auch zwei parallele Einlösungen.
  state.usedTotpHashes = (factor?.usedTotpHashes ?? []).filter((used) => Date.now() - used.at < 90_000);
  if (state.usedTotpHashes.some((used) => used.hash === state.totpHash)) {
    throw new APIError("UNAUTHORIZED", { code: "TOTP_REUSED", message: "Dieser Code wurde bereits verwendet. Warte auf den nächsten Code." });
  }
}

async function completeTwoFactor(state: TwoFactorRequest, response: Response): Promise<Response> {
  response.headers.set("cache-control", "no-store");
  if (!response.ok || !state.userId) return response;
  const { tx, userId } = state;
  const [user] = await tx.select().from(schema.user).where(eq(schema.user.id, userId));
  if (state.totpHash) {
    await tx
      .update(schema.twoFactor)
      .set({ usedTotpHashes: [...(state.usedTotpHashes ?? []), { hash: state.totpHash, at: Date.now() }] })
      .where(eq(schema.twoFactor.userId, userId));
  }
  if (user?.twoFactorEnabled === state.wasEnabled) return response;
  // Auch Sitzungen von vor der Aktivierung und die Ersatzsitzung des Plugins entwerten. Neue Anmeldung erforderlich.
  await tx.delete(schema.session).where(eq(schema.session.userId, userId));
  return Response.json({ status: true, signInAgain: true }, { headers: { "cache-control": "no-store" } });
}

/** Fehlerhafte Codes zählen weiter; unerwartete Fehler rollen Geheimnis, Aktivierung, Sitzung und Audit gemeinsam zurück. */
export async function twoFactorAuthRequest(authentication: ReturnType<typeof auth>, request: Request): Promise<Response> {
  return withActor("system:two-factor", async (tx) => {
    const state: TwoFactorRequest = { tx };
    return runTwoFactor(state, async () => {
      let response: Response;
      try {
        response = await authentication.handler(request);
      } catch (error) {
        if (!(error instanceof APIError) || error.statusCode >= 500) throw error;
        response = Response.json(error.body, { status: error.statusCode });
      }
      if (response.status >= 500) throw new Error("TWO_FACTOR_FAILED");
      return completeTwoFactor(state, response);
    });
  });
}
