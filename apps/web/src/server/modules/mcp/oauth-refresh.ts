import { randomBytes } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { currentTokenOwners, tokenEvent } from "../../token-responsibility.ts";
import { hashSecret, OAuthError, type OAuthClient } from "./oauth-clients.ts";
import { OAUTH_ACCESS_PREFIX } from "./tokens.ts";

/*
 * Access- und Refresh-Token einer Verbindung. Refresh mit Rotation (OAuth 2.1, 4.3.1): Jedes Refresh-Token gilt einmal, und
 * sein Hash bleibt in mcp_used_refresh_tokens, solange die Verbindung besteht.
 */

const REFRESH_PREFIX = "hbr_";
const ACCESS_TTL_S = 3600;
/** Eine Verbindung bleibt, solange sie innerhalb von 30 Tagen genutzt wird; jede Erneuerung schiebt das Ende hinaus */
const REFRESH_TTL_MS = 30 * 86_400_000;
/** Automatische Ereignisse: Erneuerung und Widerruf bei wiederverwendetem Refresh-Token */
const SYSTEM_ACTOR = "system:oauth";

export function issueTokens(now: Date, scopes: readonly string[]) {
  const access = `${OAUTH_ACCESS_PREFIX}${randomBytes(32).toString("base64url")}`;
  const refresh = `${REFRESH_PREFIX}${randomBytes(32).toString("base64url")}`;
  return {
    access,
    refresh,
    columns: {
      tokenHash: hashSecret(access),
      accessExpiresAt: new Date(now.getTime() + ACCESS_TTL_S * 1000),
      refreshHash: hashSecret(refresh),
      expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
    },
    response: { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: scopes.join(" ") },
  };
}

/** Widerrufene und abgelaufene Verbindungen leben nicht wieder auf; ihre verbrauchten Tokens braucht niemand mehr */
export async function deleteUsedRefreshTokens(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], now: Date) {
  const t = schema.mcpTokens;
  const used = schema.mcpUsedRefreshTokens;
  const beendet = tx
    .select({ id: t.id })
    .from(t)
    .where(or(isNotNull(t.revokedAt), lte(t.expiresAt, now)));
  await tx.delete(used).where(inArray(used.tokenId, beendet));
}

/** Beendet die Verbindung, deren Refresh-Token zweimal kam; ist sie schon widerrufen, bleibt es dabei */
async function revokeReused({ id, responsibleId }: { id: string; responsibleId: string | null }, now: Date) {
  const t = schema.mcpTokens;
  await withActor(SYSTEM_ACTOR, async (tx) => {
    const revoked = await tx
      .update(t)
      .set({ revokedAt: now })
      .where(and(eq(t.id, id), isNull(t.revokedAt)))
      .returning({ id: t.id });
    if (revoked.length) await tokenEvent(tx, SYSTEM_ACTOR, "api", id, "widerrufen (Refresh-Token doppelt benutzt)", responsibleId);
  });
}

/** Die noch nicht widerrufene Verbindung dieses Clients, die das Refresh-Token schon getauscht hat */
async function findReused(client: OAuthClient, presented: string) {
  const t = schema.mcpTokens;
  const used = schema.mcpUsedRefreshTokens;
  const [reused] = await db
    .select({ id: t.id, responsibleId: t.responsibleId })
    .from(used)
    .innerJoin(t, eq(t.id, used.tokenId))
    .where(and(eq(used.hash, presented), eq(t.oauthClientId, client.id), isNull(t.revokedAt)));
  return reused;
}

/**
 * Tauscht beide Tokens. Taucht ein schon getauschtes Refresh-Token wieder auf, hat jemand es kopiert; dann endet die ganze
 * Verbindung, auch wenn beide Anfragen gleichzeitig kommen.
 */
export async function refresh(client: OAuthClient, form: URLSearchParams, now: Date) {
  const presented = hashSecret(form.get("refresh_token") ?? "");
  const t = schema.mcpTokens;
  const [row] = await db
    .select()
    .from(t)
    .where(and(eq(t.refreshHash, presented), eq(t.oauthClientId, client.id)));
  if (!row) {
    const reused = await findReused(client, presented);
    if (reused) await revokeReused(reused, now);
    throw new OAuthError("invalid_grant", "Refresh-Token ungültig.");
  }
  const owners = await currentTokenOwners(db, now);
  if (row.revokedAt || row.disabledAt || row.expiresAt <= now || !row.responsibleId || !owners.has(row.responsibleId))
    throw new OAuthError("invalid_grant", "Die Verbindung gilt nicht mehr.");
  const tokens = issueTokens(now, row.scopes);
  // Nur tauschen, wenn noch niemand anderes mit demselben Refresh-Token schneller war; sonst ist es doppelt benutzt
  const rotated = await withActor(SYSTEM_ACTOR, async (tx) => {
    const [updated] = await tx
      .update(t)
      .set(tokens.columns)
      .where(and(eq(t.id, row.id), eq(t.refreshHash, presented)))
      .returning({ id: t.id });
    if (updated) await tx.insert(schema.mcpUsedRefreshTokens).values({ hash: presented, tokenId: row.id });
    return updated;
  });
  if (!rotated) {
    await revokeReused(row, now);
    throw new OAuthError("invalid_grant", "Refresh-Token ungültig.");
  }
  return tokens.response;
}
