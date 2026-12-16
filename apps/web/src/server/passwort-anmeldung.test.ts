import { hashPassword } from "better-auth/crypto";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cookieOf } from "./sso-test-provider.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "./test-db.ts";

/*
 * „Nur mit Passkey anmelden“ (#2280): Schalter je Zugang, Schwelle von zwei Passkeys, Ablehnung der Passwort-Anmeldung mit
 * derselben Antwort wie bei falschem Passwort, Notausgang für die Steuerberatung über den Inhaber.
 */
describe.skipIf(!testDatabaseUrl)("Nur mit Passkey anmelden (Postgres)", () => {
  let database: postgres.Sql;
  let handleAuth: typeof import("./auth.ts").handleAuth;
  const email = "inhaber@example.de";
  const password = "ein-langes-testpasswort";
  let ownerId: string;
  let client = 1;

  const request = (path: string, body?: unknown, headers?: Record<string, string>) =>
    handleAuth(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          origin: "http://localhost:3000",
          "x-forwarded-for": `127.0.1.${client++ % 250}`,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
  const signIn = (pw = password, mail = email) => request("/sign-in/email", { email: mail, password: pw });
  const session = async () => {
    const response = await signIn();
    expect(response.status).toBe(200);
    return cookieOf(response.headers);
  };
  /** Eine per Passkey eröffnete Sitzung; WebAuthn gibt es im Test nicht, die Art der Anmeldung setzt der Test (Playwright prüft den echten Weg) */
  const passkeySitzung = async () => {
    const cookie = await session();
    const token = decodeURIComponent(cookie.match(/session_token=([^;]+)/)![1]!).split(".")[0]!;
    await database`update session set login_method = 'passkey' where token = ${token}`;
    return cookie;
  };
  const addPasskeys = async (userId: string, n: number) => {
    for (let i = 0; i < n; i++) {
      const id = `${userId}-pk-${Math.random().toString(36).slice(2)}`;
      await database`insert into passkey(id, name, public_key, user_id, credential_id, counter, device_type, backed_up)
        values (${id}, 'Haben', 'schluessel', ${userId}, ${id}, 0, 'singleDevice', false)`;
    }
  };
  const passkeyIds = async (userId: string) => (await database`select id from passkey where user_id = ${userId} order by id`).map((row) => row.id as string);
  const drei = async (userId: string) => {
    const ids = await passkeyIds(userId);
    if (ids.length < 3) throw new Error("drei Passkeys erwartet");
    return ids as [string, string, string, ...string[]];
  };
  const disabledAt = async (userId: string) =>
    (await database`select password_login_disabled_at from "user" where id = ${userId}`)[0]!.password_login_disabled_at;
  const sessions = async (userId: string) => (await database`select id from session where user_id = ${userId}`).length;
  const schalten = (cookie: string, nurPasskey: boolean) => request("/password-login", { nurPasskey }, { cookie });

  beforeAll(async () => {
    database = await setupTestDb();
    ({ handleAuth } = await import("./auth.ts"));
  }, 60_000);

  beforeEach(async () => {
    await leeren(database)`truncate "user", audit_log, audit_chain cascade`;
    const { setupCode } = await import("./setup-code.ts");
    const signedUp = await request("/sign-up/email", { name: "Inhaber", email, password }, { "x-haben-setup-code": setupCode() });
    expect(signedUp.ok).toBe(true);
    ownerId = (await signedUp.json()).user.id;
  });

  afterAll(async () => {
    await database?.end();
    await (await import("./db/index.ts")).closeDatabase();
  });

  it("lässt sich erst mit zwei Passkeys einschalten, auch direkt am Server", async () => {
    const cookie = await session();
    const ohne = await schalten(cookie, true);
    expect(ohne.status).toBe(400);
    expect((await ohne.json()).message).toMatch(/zwei Passkeys/);
    await addPasskeys(ownerId, 1);
    expect((await schalten(cookie, true)).status).toBe(400);
    expect(await disabledAt(ownerId)).toBeNull();
    expect(await sessions(ownerId)).toBeGreaterThan(0);
  });

  it("schaltet nur aus einer per Passkey eröffneten Sitzung ein, damit einer an dieser Adresse geht", async () => {
    await addPasskeys(ownerId, 2);
    const cookie = await session();
    expect((await database`select login_method from session where user_id = ${ownerId}`).map((row) => row.login_method)).toContain("passwort");
    const mitPasswort = await schalten(cookie, true);
    expect(mitPasswort.status).toBe(400);
    expect((await mitPasswort.json()).message).toMatch(/mit einem Passkey an/);
    expect(await disabledAt(ownerId)).toBeNull();
    expect(await sessions(ownerId)).toBeGreaterThan(0);
  });

  it("beendet beim Einschalten alle Sitzungen und lehnt das richtige Passwort ab wie ein falsches", async () => {
    await addPasskeys(ownerId, 2);
    const cookie = await passkeySitzung();
    await session();
    const eingeschaltet = await schalten(cookie, true);
    expect(eingeschaltet.status).toBe(200);
    expect(await disabledAt(ownerId)).not.toBeNull();
    expect(await sessions(ownerId)).toBe(0);
    expect(await (await request("/get-session", undefined, { cookie })).json()).toBeNull();

    const anmeldungen = async () => (await database`select id from user_logins where user_id = ${ownerId}`).length;
    const vorher = await anmeldungen();
    const richtig = await signIn();
    const falsch = await signIn("ein-falsches-testpasswort");
    expect(richtig.status).toBe(401);
    expect(richtig.status).toBe(falsch.status);
    expect(await richtig.json()).toEqual(await falsch.json());
    expect(richtig.headers.getSetCookie()).toEqual([]);
    expect(await sessions(ownerId)).toBe(0);
    // Keine Anmeldung im Protokoll, wohl aber das Einschalten mit dem Zugang als Akteur, ohne Geheimnisse
    expect(await anmeldungen()).toBe(vorher);
    const audit = await database`select actor, old_value, new_value from audit_log where table_name = 'user' and action = 'UPDATE'`;
    const schalter = audit.filter((row) => row.new_value?.password_login_disabled_at && !row.old_value?.password_login_disabled_at);
    expect(schalter).toHaveLength(1);
    expect(schalter[0]!.actor).toBe(ownerId);
    expect(JSON.stringify(audit)).not.toContain(password);
  });

  it("lehnt das richtige Passwort eines gesperrten Zugangs mit Schalter ab wie ein falsches", async () => {
    const stbPassword = "kanzlei-testpasswort";
    await database`insert into "user"(id, name, email, role) values ('stb', 'Kanzlei', 'kanzlei@example.de', 'steuerberatung')`;
    await database`insert into account(id, account_id, provider_id, user_id, password) values ('stb-pw', 'stb', 'credential', 'stb', ${await hashPassword(stbPassword)})`;
    await addPasskeys("stb", 2);
    await database`update "user" set password_login_disabled_at = now(), locked_at = now() where id = 'stb'`;
    const richtig = await signIn(stbPassword, "kanzlei@example.de");
    const falsch = await signIn("ein-falsches-testpasswort", "kanzlei@example.de");
    expect(richtig.status).toBe(falsch.status);
    expect(await richtig.json()).toEqual(await falsch.json());
    const kopf = (response: Response) => [...response.headers].filter(([name]) => name !== "date");
    expect(kopf(richtig)).toEqual(kopf(falsch));
  });

  it("zählt Einschalten und gleichzeitiges Entfernen eines Passkeys nacheinander", async () => {
    await addPasskeys(ownerId, 2);
    const cookie = await passkeySitzung();
    const [erster] = await passkeyIds(ownerId);
    const results = await Promise.all([
      database.begin(async (tx) => {
        await tx`delete from passkey where id = ${erster!}`;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }),
      new Promise((resolve) => setTimeout(resolve, 50)).then(() => schalten(cookie, true)),
    ]);
    expect((results[1] as Response).status).toBe(400);
    expect(await disabledAt(ownerId)).toBeNull();
    expect(await passkeyIds(ownerId)).toHaveLength(1);
  });

  it("hält beim Entfernen mindestens zwei Passkeys, solange der Schalter an ist", async () => {
    await addPasskeys(ownerId, 3);
    const cookie = await session();
    // Schalter am Endpunkt vorbei, damit die Sitzung bleibt (eine Anmeldung per Passkey gibt es im Test nicht)
    await database`update "user" set password_login_disabled_at = now() where id = ${ownerId}`;
    const [erster, zweiter, dritter] = await drei(ownerId);
    expect((await request("/passkey/delete-passkey", { id: erster }, { cookie })).status).toBe(200);
    const vorletzter = await request("/passkey/delete-passkey", { id: zweiter }, { cookie });
    expect(vorletzter.status).toBe(400);
    expect((await vorletzter.json()).message).toMatch(/mindestens zwei Passkeys/);
    expect(await passkeyIds(ownerId)).toEqual([zweiter, dritter]);
    // Auch an Better Auth vorbei
    await expect(database`delete from passkey where id = ${zweiter}`).rejects.toThrow(/mindestens zwei Passkeys/);

    await database`update "user" set password_login_disabled_at = null where id = ${ownerId}`;
    expect((await request("/passkey/delete-passkey", { id: zweiter }, { cookie })).status).toBe(200);
  });

  it("zählt zwei gleichzeitige Löschungen nacheinander", async () => {
    await addPasskeys(ownerId, 3);
    await database`update "user" set password_login_disabled_at = now() where id = ${ownerId}`;
    const [erster, zweiter] = await drei(ownerId);
    const other = postgres(testDatabaseUrl!, { max: 1, onnotice: () => {} });
    try {
      const results = await Promise.allSettled([
        database.begin(async (tx) => {
          await tx`delete from passkey where id = ${erster}`;
          await new Promise((resolve) => setTimeout(resolve, 200));
        }),
        new Promise((resolve) => setTimeout(resolve, 50)).then(() => other`delete from passkey where id = ${zweiter}`),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(await passkeyIds(ownerId)).toHaveLength(2);
    } finally {
      await other.end();
    }
  });

  it("lässt die Passwort-Anmeldung nach dem Ausschalten wieder zu", async () => {
    await addPasskeys(ownerId, 2);
    const cookie = await session();
    await database`update "user" set password_login_disabled_at = now() where id = ${ownerId}`;
    expect((await signIn()).status).toBe(401);
    const aus = await schalten(cookie, false);
    expect(aus.status).toBe(200);
    expect(await disabledAt(ownerId)).toBeNull();
    expect((await signIn()).status).toBe(200);
    expect((await schalten("", false)).status).toBe(401);
  });

  it("ändert das Passwort auch bei eingeschaltetem Schalter, der Schalter bleibt an (#2302)", async () => {
    await addPasskeys(ownerId, 2);
    const cookie = await session();
    await database`update "user" set password_login_disabled_at = now() where id = ${ownerId}`;
    const neu = "ein-neues-langes-testpasswort";
    const geaendert = await request("/change-password", { currentPassword: password, newPassword: neu, revokeOtherSessions: true }, { cookie });
    expect(geaendert.status).toBe(200);
    expect(await disabledAt(ownerId)).not.toBeNull();
    expect(await sessions(ownerId)).toBe(0);
    // Das neue Passwort gilt erst nach dem Wiederzulassen
    expect((await signIn(neu)).status).toBe(401);
    await database`update "user" set password_login_disabled_at = null where id = ${ownerId}`;
    expect((await signIn(neu)).status).toBe(200);
  });

  it("entfernt einen Zugang samt Passkeys auch bei eingeschaltetem Schalter", async () => {
    await database`insert into "user"(id, name, email, role) values ('stb', 'Kanzlei', 'kanzlei@example.de', 'steuerberatung')`;
    await addPasskeys("stb", 2);
    await database`update "user" set password_login_disabled_at = now() where id = 'stb'`;
    const { removeAccount } = await import("./modules/zugang/index.ts");
    await removeAccount(ownerId, "stb");
    expect(await passkeyIds("stb")).toEqual([]);
  });

  it("der Inhaber setzt den Schalter der Steuerberatung unter Zugänge zurück", async () => {
    const stbPassword = "kanzlei-testpasswort";
    await database`insert into "user"(id, name, email, role) values ('stb', 'Kanzlei', 'kanzlei@example.de', 'steuerberatung')`;
    await database`insert into account(id, account_id, provider_id, user_id, password) values ('stb-pw', 'stb', 'credential', 'stb', ${await hashPassword(stbPassword)})`;
    await addPasskeys("stb", 2);
    await database`update "user" set password_login_disabled_at = now() where id = 'stb'`;
    expect((await signIn(stbPassword, "kanzlei@example.de")).status).toBe(401);
    const { allowPasswordLogin, listAccounts } = await import("./modules/zugang/index.ts");
    expect((await listAccounts()).find((account) => account.id === "stb")?.passwordLoginDisabledAt).toBeInstanceOf(Date);
    await expect(allowPasswordLogin(ownerId, ownerId)).rejects.toThrow(/Inhaber/);
    await allowPasswordLogin(ownerId, "stb");
    expect(await disabledAt("stb")).toBeNull();
    expect((await signIn(stbPassword, "kanzlei@example.de")).status).toBe(200);
    const [eintrag] = await database`select actor from audit_log where table_name = 'user' and row_id = 'stb' and action = 'UPDATE' order by id desc limit 1`;
    expect(eintrag!.actor).toBe(ownerId);
  });
});
