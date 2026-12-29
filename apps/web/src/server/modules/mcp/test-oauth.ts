import { createHash, randomBytes } from "node:crypto";
import { expect } from "vitest";

/* Helfer für die Postgres-Tests des OAuth-Wegs: Registrieren, Zustimmen, Token holen und /api/mcp aufrufen */

export const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
export const actor = "test-user";

// Erst nach setupTestDb laden: Die Module lesen die Verbindung zur Datenbank beim Import
let modules: { mcp: typeof import("./index.ts"); server: typeof import("./server.ts") } | undefined;
const mcp = () => modules!.mcp;
const server = () => modules!.server;
let ip = 0;

export async function loadOAuthModules() {
  modules = { mcp: await import("./index.ts"), server: await import("./server.ts") };
  return modules;
}

/** Jede Anfrage von einer eigenen Adresse, damit das Rate-Limit nur greift, wo es geprüft wird */
export const headers = (extra: Record<string, string> = {}) => ({ "x-forwarded-for": `10.0.0.${++ip % 250}`, ...extra });

/** Ausgeschaltet antworten die Endpunkte mit einer schlichten 404 ohne JSON */
export const jsonBody = (response: Response) => (response.headers.get("content-type")?.includes("json") ? response.json() : Promise.resolve({}));

export async function register(body: Record<string, unknown>, from = headers()) {
  const response = await mcp().handleRegister(
    new Request("http://localhost:3000/api/oauth/register", {
      method: "POST",
      headers: { ...from, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: (await jsonBody(response)) as Record<string, string> };
}

export function token(form: Record<string, string>, extra: Record<string, string> = {}, now?: Date) {
  return mcp()
    .handleToken(
      new Request("http://localhost:3000/api/oauth/token", {
        method: "POST",
        headers: headers({ "Content-Type": "application/x-www-form-urlencoded", ...extra }),
        body: new URLSearchParams(form).toString(),
      }),
      now,
    )
    .then(async (response) => ({ status: response.status, body: (await jsonBody(response)) as Record<string, string | number> }));
}

export function rpc(bearer: string, writeTools: readonly import("./index.ts").McpWriteTool[] = []) {
  return server().handleMcpRequest(
    new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }),
    writeTools,
  );
}

export const pkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

/** Zustimmung des Inhabers; gibt den Code aus dem Rücksprung zurück */
export async function approve(clientId: string, challenge: string, state = "xyz", extra: import("./oauth.ts").OAuthExtraScope[] = [], scope?: string) {
  const url = new URL(
    await mcp().decideAuthorization(
      { response_type: "code", client_id: clientId, redirect_uri: CLAUDE, state, scope, code_challenge: challenge, code_challenge_method: "S256" },
      { id: actor, signedInAt: new Date() },
      true,
      extra,
    ),
  );
  expect(url.origin + url.pathname).toBe(CLAUDE);
  expect(url.searchParams.get("state")).toBe(state);
  return url.searchParams.get("code")!;
}

export async function connect() {
  const { body: client } = await register({ redirect_uris: [CLAUDE], client_name: "Claude", token_endpoint_auth_method: "none" });
  const { verifier, challenge } = pkce();
  const code = await approve(client.client_id!, challenge);
  const issued = await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: client.client_id!, redirect_uri: CLAUDE });
  expect(issued.status).toBe(200);
  return { clientId: client.client_id!, ...(issued.body as { access_token: string; refresh_token: string }) };
}
