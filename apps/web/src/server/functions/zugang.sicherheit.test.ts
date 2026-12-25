import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cookieOf } from "../sso-test-provider.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";
import { mitRumpf, type ServerFn, serverFnAufrufen } from "../test-server-fn.ts";

/*
 * Angriff mit einer fremden offenen Sitzung (#3937), aus der unabhängigen Sicherheitsprüfung: Wer an das Cookie eines
 * Inhabers kommt, legt damit keine Einladung, keinen Passwortlink und kein API-Token an und sperrt oder entfernt keinen
 * Inhaber. Es laufen die echten Server Functions (test-server-fn.ts) mit echten Sitzungen.
 */

vi.mock("@tanstack/react-start", async (original) => {
  const echt = await original<typeof import("@tanstack/react-start")>();
  return { ...echt, createServerFn: mitRumpf(echt.createServerFn) };
});

const FNS = [
  "createInvitationFn",
  "revokeInvitationFn",
  "createPasswordLinkFn",
  "revokePasswordLinkFn",
  "changeAccountFn",
  "createMcpTokenFn",
  "revokeMcpTokenFn",
] as const;
const NEU_ANMELDEN = /ersten fünf Minuten nach der Anmeldung/;

describe.skipIf(!testDatabaseUrl)("Einladungen, Links, Tokens und Inhaber nur mit frischer Anmeldung (Postgres)", () => {
  let sql: postgres.Sql;
  let handleAuth: typeof import("../auth.ts").handleAuth;
  let zugang: typeof import("../modules/zugang/index.ts");
  let fns: Record<(typeof FNS)[number], ServerFn>;
  let setMcpEnabled: typeof import("../modules/mcp/index.ts").setMcpEnabled;
  let startOptions: unknown;
  let setupCode: string;
  let erika: { id: string; cookie: string };
  let max: { id: string; cookie: string };
  let kanzlei: { id: string; cookie: string };
  let adresse = 1;

  async function anlegen(name: string, headers: Record<string, string>) {
    const response = await handleAuth(
      new Request("http://localhost:3000/api/auth/sign-up/email", {
        method: "POST",
        headers: { origin: "http://localhost:3000", "x-forwarded-for": `127.0.7.${adresse++ % 250}`, "content-type": "application/json", ...headers },
        body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.de`, password: "ein-langes-testpasswort" }),
      }),
    );
    expect(response.status).toBe(200);
    return { id: (await response.json()).user.id as string, cookie: cookieOf(response.headers) };
  }
  const einladen = async (name: string, role: "inhaber" | "steuerberatung") =>
    anlegen(name, { "x-haben-einladung": (await zugang.createInvitation(erika.id, { label: name, role })).token });
  const alsErika = (fn: keyof typeof fns, data: unknown) =>
    serverFnAufrufen(fns[fn], { method: "POST", headers: { cookie: erika.cookie }, data, startOptions });
  const angemeldetVor = (minuten: number) => sql`update session set created_at = now() - make_interval(mins => ${minuten}) where user_id = ${erika.id}`;
  const stand = async () =>
    Object.fromEntries((await sql`select name, locked_at is not null as gesperrt from "user"`).map((r) => [r.name, r.gesperrt ? "gesperrt" : "aktiv"]));

  beforeAll(async () => {
    sql = await setupTestDb();
    ({ handleAuth } = await import("../auth.ts"));
    zugang = await import("../modules/zugang/index.ts");
    ({ setMcpEnabled } = await import("../modules/mcp/index.ts"));
    fns = { ...(await import("./zugang.ts")), ...(await import("./mcp.ts")) } as unknown as typeof fns;
    // Lädt auch react-start/server mit seinem Speicher für die Anfrage
    startOptions = await (await import("../../start.ts")).startInstance.getOptions();
    await import("@tanstack/react-start/server");
    setupCode = (await import("../setup-code.ts")).setupCode();
  }, 60_000);

  beforeEach(async () => {
    await leeren(sql)`truncate "user", invitations, mcp_tokens, audit_log, audit_chain cascade`;
    erika = await anlegen("Erika", { "x-haben-setup-code": setupCode });
    max = await einladen("Max", "inhaber");
    kanzlei = await einladen("Kanzlei", "steuerberatung");
  });

  afterAll(async () => {
    await sql?.end();
    await (await import("../db/index.ts")).closeDatabase();
  });

  it.each([
    ["Einladung als Inhaber", "createInvitationFn", () => ({ label: "Mallory", role: "inhaber" }), "invitations"],
    ["Einladung der Steuerberatung", "createInvitationFn", () => ({ label: "Mallory", role: "steuerberatung" }), "invitations"],
    ["Link für ein neues Passwort", "createPasswordLinkFn", () => kanzlei.id, "password_reset_links"],
    ["API-Token", "createMcpTokenFn", () => ({ name: "Mallory", days: 365 }), "mcp_tokens"],
  ] as const)("%s: eine alte Sitzung legt nichts an, eine frische schon", async (_, fn, data, tabelle) => {
    await setMcpEnabled(erika.id, true);
    const zeilen = async () => (await sql`select 1 from ${sql(tabelle)}`).length;
    const vorher = await zeilen();
    await angemeldetVor(6);
    expect((await alsErika(fn, data())).error?.message).toMatch(NEU_ANMELDEN);
    expect(await zeilen()).toBe(vorher);
    await angemeldetVor(4);
    expect((await alsErika(fn, data())).error).toBeUndefined();
    expect(await zeilen()).toBe(vorher + 1);
  });

  it("Zurückziehen und Widerrufen gehen auch mit einer alten Sitzung", async () => {
    await setMcpEnabled(erika.id, true);
    await alsErika("createInvitationFn", { label: "Kanzlei Zwei", role: "steuerberatung" });
    await alsErika("createPasswordLinkFn", kanzlei.id);
    await alsErika("createMcpTokenFn", { name: "Shop", days: 30 });
    const [einladung] = await sql`select id from invitations where label = 'Kanzlei Zwei'`;
    const [token] = await sql`select id from mcp_tokens`;
    await angemeldetVor(60);
    expect((await alsErika("revokeInvitationFn", einladung!.id)).error).toBeUndefined();
    expect((await alsErika("revokePasswordLinkFn", kanzlei.id)).error).toBeUndefined();
    expect((await alsErika("revokeMcpTokenFn", { id: token!.id })).error).toBeUndefined();
  });

  it.each(["sperren", "entsperren", "entfernen"] as const)("eine alte Sitzung darf einen Inhaber nicht %s, eine frische schon", async (action) => {
    if (action === "entsperren") await zugang.lockAccount(erika.id, max.id);
    const vorher = await stand();
    await angemeldetVor(6);
    expect((await alsErika("changeAccountFn", { userId: max.id, action })).error?.message).toMatch(NEU_ANMELDEN);
    expect(await stand()).toEqual(vorher);
    // Andere Zugänge betrifft das nicht
    expect((await alsErika("changeAccountFn", { userId: kanzlei.id, action })).error).toBeUndefined();

    await angemeldetVor(4);
    expect((await alsErika("changeAccountFn", { userId: max.id, action })).error).toBeUndefined();
    expect((await stand()).Max).toBe({ sperren: "gesperrt", entsperren: "aktiv", entfernen: undefined }[action]);
  });
});
