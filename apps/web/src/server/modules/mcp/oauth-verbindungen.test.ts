import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { actor, connect, loadOAuthModules, pkce, rpc, token } from "./test-oauth.ts";

/* Was für bestehende Clients und Verbindungen gilt: erlaubte Rücksprungadressen und verbrauchte Refresh-Tokens */

describe.skipIf(!testDatabaseUrl)("Bestehende OAuth-Verbindungen (Postgres)", () => {
  let mcp: typeof import("./index.ts");
  let sql: postgres.Sql;

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${actor}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    ({ mcp } = await loadOAuthModules());
  }, 30_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    mcp.resetOAuthStateForTests();
    await leeren(sql)`truncate mcp_calls, mcp_tokens, mcp_oauth_clients, token_events, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, steuernummer, bundesland) values (1, 'Testfirma', 'Musterstraße 1', '77815', 'Bühl', '35/123/45678', 'BW')`;
    await mcp.setMcpEnabled(actor, true);
  });

  const refresh = (refresh_token: string, client_id: string) => token({ grant_type: "refresh_token", refresh_token, client_id });

  it("leitet auch bei einem früher registrierten Client nur an heute erlaubte Adressen weiter", async () => {
    const alt = "https://claude.ai/cb";
    await sql`insert into mcp_oauth_clients (client_id, name, redirect_uris) values ('frueher', 'Alt', array[${alt}])`;
    const params = { response_type: "code", client_id: "frueher", code_challenge: pkce().challenge, code_challenge_method: "S256" };
    expect((await mcp.checkAuthorizeRequest({ ...params, redirect_uri: alt })).kind).toBe("fehler");
    // Ohne redirect_uri gälte die einzige registrierte
    expect((await mcp.checkAuthorizeRequest(params)).kind).toBe("fehler");
    await expect(mcp.decideAuthorization(params, { id: actor, signedInAt: new Date() }, true)).rejects.toThrow(/Rücksprungadresse/);
  });

  it("beendet die Verbindung bei jedem schon verbrauchten Refresh-Token, auch einem älteren", async () => {
    const first = await connect();
    const second = await refresh(first.refresh_token, first.clientId);
    const third = await refresh(String(second.body.refresh_token), first.clientId);
    const fourth = await refresh(String(third.body.refresh_token), first.clientId);
    expect(fourth.status).toBe(200);

    expect((await refresh(first.refresh_token, first.clientId)).body.error).toBe("invalid_grant");
    expect((await mcp.listMcpTokens())[0]!.status).toBe("widerrufen");
    expect((await rpc(String(fourth.body.access_token))).status).toBe(401);
    expect((await refresh(String(fourth.body.refresh_token), first.clientId)).body.error).toBe("invalid_grant");
  });

  it("lässt die Verbindung bestehen, wenn ein anderer Client ein verbrauchtes Token vorlegt", async () => {
    const first = await connect();
    const other = await connect();
    const second = await refresh(first.refresh_token, first.clientId);
    expect((await refresh(first.refresh_token, other.clientId)).body.error).toBe("invalid_grant");
    expect((await refresh(String(second.body.refresh_token), first.clientId)).status).toBe(200);
  });

  it("räumt beim nächsten Verbinden die verbrauchten Tokens beendeter Verbindungen weg", async () => {
    const widerrufen = await connect();
    const abgelaufen = await connect();
    const aktiv = await connect();
    for (const { refresh_token, clientId } of [widerrufen, abgelaufen, aktiv]) expect((await refresh(refresh_token, clientId)).status).toBe(200);
    const [erste, zweite, dritte] = await sql`select id from mcp_tokens order by created_at`;
    await sql`update mcp_tokens set revoked_at = now() where id = ${erste!.id}`;
    await sql`update mcp_tokens set expires_at = now() - interval '1 minute' where id = ${zweite!.id}`;
    await connect();
    expect(await sql`select token_id from mcp_used_refresh_tokens`).toEqual([{ token_id: dritte!.id }]);
  });
});
