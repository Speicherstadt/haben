import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cookieOf } from "../sso-test-provider.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";
import { mitRumpf, type ServerFn, serverFnAufrufen } from "../test-server-fn.ts";

/*
 * Angriff mit einer fremden offenen Sitzung (#3937), aus der unabhängigen Sicherheitsprüfung: Wer an das Cookie eines
 * Inhabers kommt, lädt sich nicht selbst als Inhaber ein und sperrt oder entfernt keinen. Es laufen die echten Server
 * Functions (test-server-fn.ts) mit echten Sitzungen.
 */

vi.mock("@tanstack/react-start", async (original) => {
  const echt = await original<typeof import("@tanstack/react-start")>();
  return { ...echt, createServerFn: mitRumpf(echt.createServerFn) };
});

const NEU_ANMELDEN = /ersten fünf Minuten nach der Anmeldung/;

describe.skipIf(!testDatabaseUrl)("Zugänge von Inhabern nur mit frischer Anmeldung (Postgres)", () => {
  let sql: postgres.Sql;
  let handleAuth: typeof import("../auth.ts").handleAuth;
  let zugang: typeof import("../modules/zugang/index.ts");
  let fns: Record<"createInvitationFn" | "changeAccountFn", ServerFn>;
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
    const { createInvitationFn, changeAccountFn } = await import("./zugang.ts");
    fns = { createInvitationFn, changeAccountFn } as unknown as typeof fns;
    // Lädt auch react-start/server mit seinem Speicher für die Anfrage
    startOptions = await (await import("../../start.ts")).startInstance.getOptions();
    await import("@tanstack/react-start/server");
    setupCode = (await import("../setup-code.ts")).setupCode();
  }, 60_000);

  beforeEach(async () => {
    await leeren(sql)`truncate "user", invitations, audit_log, audit_chain cascade`;
    erika = await anlegen("Erika", { "x-haben-setup-code": setupCode });
    max = await einladen("Max", "inhaber");
    kanzlei = await einladen("Kanzlei", "steuerberatung");
  });

  afterAll(async () => {
    await sql?.end();
    await (await import("../db/index.ts")).closeDatabase();
  });

  it("eine alte Sitzung lädt keinen Inhaber ein, die Steuerberatung schon", async () => {
    await angemeldetVor(6);
    const antwort = await alsErika("createInvitationFn", { label: "Mallory", role: "inhaber" });
    expect(antwort.error?.message).toMatch(NEU_ANMELDEN);
    expect(await sql`select 1 from invitations where label = 'Mallory'`).toHaveLength(0);
    expect((await alsErika("createInvitationFn", { label: "Kanzlei Zwei", role: "steuerberatung" })).result).toMatchObject({
      url: expect.stringContaining("/einladung/"),
    });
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
