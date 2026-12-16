import { hashPassword } from "better-auth/crypto";
import { createHash } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cookieOf } from "./sso-test-provider.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "./test-db.ts";

/*
 * Link für ein neues Passwort (#2300): Der Inhaber erzeugt ihn für einen Zugang der Steuerberatung, die damit über
 * /api/auth/password-link ein neues Passwort setzt. Einmal, 72 Stunden, nur der Hash gespeichert, ein neuer Link und
 * Zurückziehen entwerten den vorigen; nie für den Inhaber oder einen gesperrten Zugang, alles im Änderungsprotokoll.
 */
describe.skipIf(!testDatabaseUrl)("Link für ein neues Passwort (Postgres)", () => {
  let database: postgres.Sql;
  let handleAuth: typeof import("./auth.ts").handleAuth;
  let zugang: typeof import("./modules/zugang/index.ts");
  const ownerEmail = "inhaber@example.de";
  const ownerPassword = "ein-langes-testpasswort";
  const stbEmail = "kanzlei@example.de";
  const stbPassword = "kanzlei-testpasswort";
  const neu = "ein-ganz-neues-passwort";
  let ownerId: string;
  let client = 1;

  const request = (path: string, body?: unknown, headers?: Record<string, string>) =>
    handleAuth(
      new Request(`http://localhost:3000/api/auth${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          origin: "http://localhost:3000",
          "x-forwarded-for": `127.0.2.${client++ % 250}`,
          ...(body ? { "content-type": "application/json" } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    );
  const signIn = (password: string, email = stbEmail) => request("/sign-in/email", { email, password });
  const einloesen = (token: string, password = neu) => request("/password-link", { token, password });
  const sessions = async (userId: string) => (await database`select id from session where user_id = ${userId}`).length;
  const links = () => database`select * from password_reset_links order by created_at, id`;
  const credential = async () => (await database`select password from account where user_id = 'stb' and provider_id = 'credential'`)[0]?.password as string;
  const sha256 = (token: string) => createHash("sha256").update(token).digest("hex");

  beforeAll(async () => {
    database = await setupTestDb();
    ({ handleAuth } = await import("./auth.ts"));
    zugang = await import("./modules/zugang/index.ts");
  }, 60_000);

  beforeEach(async () => {
    await leeren(database)`truncate "user", password_reset_links, password_changes, audit_log, audit_chain cascade`;
    const { setupCode } = await import("./setup-code.ts");
    const signedUp = await request("/sign-up/email", { name: "Inhaber", email: ownerEmail, password: ownerPassword }, { "x-haben-setup-code": setupCode() });
    expect(signedUp.ok).toBe(true);
    ownerId = (await signedUp.json()).user.id;
    await database`insert into "user"(id, name, email, role) values ('stb', 'Kanzlei', ${stbEmail}, 'steuerberatung')`;
    await database`insert into account(id, account_id, provider_id, user_id, password) values ('stb-pw', 'stb', 'credential', 'stb', ${await hashPassword(stbPassword)})`;
  });

  afterAll(async () => {
    await database?.end();
    await (await import("./db/index.ts")).closeDatabase();
  });

  it("gilt 72 Stunden, in der Datenbank steht nur der SHA-256 des Tokens", async () => {
    const now = new Date("2026-11-30T10:00:00Z");
    const { token, expiresAt } = await zugang.createPasswordLink(ownerId, "stb", now);
    expect(token).toMatch(/^[\w-]{43}$/);
    expect(expiresAt.getTime() - now.getTime()).toBe(72 * 3_600_000);
    const [row] = await links();
    expect(row).toMatchObject({ user_id: "stb", created_by: ownerId, token_hash: sha256(token), redeemed_at: null, revoked_at: null });
    expect(JSON.stringify(row)).not.toContain(token);
  });

  it("setzt das Passwort einmal: danach geht es auch nach „Nur mit Passkey“, alle Sitzungen enden, Passkeys bleiben", async () => {
    expect((await signIn(stbPassword)).status).toBe(200);
    const cookie = cookieOf((await signIn(stbPassword)).headers);
    for (const id of ["pk-1", "pk-2"]) {
      await database`insert into passkey(id, name, public_key, user_id, credential_id, counter, device_type, backed_up)
        values (${id}, 'Haben', 'schluessel', 'stb', ${id}, 0, 'singleDevice', false)`;
    }
    await database`update "user" set password_login_disabled_at = now() where id = 'stb'`;
    const { token } = await zugang.createPasswordLink(ownerId, "stb");

    const response = await einloesen(token);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await sessions("stb")).toBe(0);
    expect(await (await request("/get-session", undefined, { cookie })).json()).toBeNull();
    const [user] = await database`select password_login_disabled_at, locked_at from "user" where id = 'stb'`;
    expect(user).toEqual({ password_login_disabled_at: null, locked_at: null });
    expect(await database`select id from passkey where user_id = 'stb' order by id`).toEqual([{ id: "pk-1" }, { id: "pk-2" }]);
    expect(await database`select user_id from password_changes`).toEqual([{ user_id: "stb" }]);
    expect((await links())[0]!.redeemed_at).not.toBeNull();

    expect((await signIn(stbPassword)).status).toBe(401);
    expect((await signIn(neu)).status).toBe(200);
    // Ein zweites Mal gilt derselbe Link nicht, das Passwort bleibt
    const zweites = await einloesen(token, "noch-ein-anderes-passwort");
    expect(zweites.status).toBe(400);
    expect((await zweites.json()).message).toMatch(/schon ein Passwort gesetzt\? Dann melde dich damit an/);
    expect((await signIn(neu)).status).toBe(200);
  });

  it("lehnt einen abgelaufenen Link ab", async () => {
    const { token } = await zugang.createPasswordLink(ownerId, "stb", new Date(Date.now() - 72 * 3_600_000 - 1000));
    const vorher = await credential();
    expect((await einloesen(token)).status).toBe(400);
    expect(await credential()).toBe(vorher);
    expect(await zugang.openPasswordLinks()).toEqual([]);
  });

  it("ein neuer Link und Zurückziehen entwerten den vorigen; offen ist je Zugang höchstens einer", async () => {
    const erster = await zugang.createPasswordLink(ownerId, "stb");
    const zweiter = await zugang.createPasswordLink(ownerId, "stb");
    expect((await einloesen(erster.token)).status).toBe(400);
    expect(await zugang.openPasswordLinks()).toEqual([{ userId: "stb", expiresAt: zweiter.expiresAt }]);
    await zugang.revokePasswordLink(ownerId, "stb");
    expect((await einloesen(zweiter.token)).status).toBe(400);
    await expect(zugang.revokePasswordLink(ownerId, "stb")).rejects.toThrow(/schon eingelöst oder zurückgezogen/);
    expect((await links()).map((row) => row.revoked_at !== null)).toEqual([true, true]);
    expect((await signIn(stbPassword)).status).toBe(200);

    await zugang.createPasswordLink(ownerId, "stb");
    await expect(
      database`insert into password_reset_links(token_hash, user_id, created_by, expires_at) values ('x', 'stb', ${ownerId}, now() + interval '1 hour')`,
    ).rejects.toThrow(/password_reset_links_open/);
  });

  it("gibt es nicht für den Inhaber und keinen gesperrten Zugang, auch nicht direkt am Server", async () => {
    await expect(zugang.createPasswordLink(ownerId, ownerId)).rejects.toThrow(/Inhabers/);
    await expect(zugang.createPasswordLink(ownerId, "unbekannt")).rejects.toThrow(/gibt es nicht/);
    // Am Modul vorbei angelegt: auch dann setzt er das Passwort des Inhabers nicht
    const fremd = "ein-token-fuer-den-inhaber";
    await database`insert into password_reset_links(token_hash, user_id, created_by, expires_at) values (${sha256(fremd)}, ${ownerId}, ${ownerId}, now() + interval '1 hour')`;
    expect((await einloesen(fremd)).status).toBe(400);
    expect((await signIn(ownerPassword, ownerEmail)).status).toBe(200);

    await zugang.lockAccount(ownerId, "stb");
    await expect(zugang.createPasswordLink(ownerId, "stb")).rejects.toThrow(/zuerst frei/);
    // Am Modul vorbei offen gelassen: auch dann setzt ein gesperrter Zugang kein Passwort
    const gesperrt = "ein-token-fuer-den-gesperrten-zugang";
    await database`insert into password_reset_links(token_hash, user_id, created_by, expires_at) values (${sha256(gesperrt)}, 'stb', ${ownerId}, now() + interval '1 hour')`;
    const vorher = await credential();
    expect((await einloesen(gesperrt)).status).toBe(400);
    expect(await credential()).toBe(vorher);
    expect((await database`select locked_at from "user" where id = 'stb'`)[0]!.locked_at).not.toBeNull();
  });

  it("Sperren zieht einen offenen Link zurück; nach dem Freigeben gilt er nicht wieder (#2300, Thomas)", async () => {
    const { token } = await zugang.createPasswordLink(ownerId, "stb");
    await zugang.lockAccount(ownerId, "stb");
    expect((await links())[0]!.revoked_at).not.toBeNull();
    const [eintrag] = await database`select actor from audit_log where table_name = 'password_reset_links' and action = 'UPDATE'`;
    expect(eintrag!.actor).toBe(ownerId);
    await zugang.unlockAccount(ownerId, "stb");
    expect(await zugang.openPasswordLinks()).toEqual([]);
    expect((await einloesen(token)).status).toBe(400);
    expect((await signIn(stbPassword)).status).toBe(200);
  });

  it("steht mit Akteur im Änderungsprotokoll, ohne Token, Passwort oder dessen Hash", async () => {
    const zurueck = await zugang.createPasswordLink(ownerId, "stb");
    await zugang.revokePasswordLink(ownerId, "stb");
    const { token } = await zugang.createPasswordLink(ownerId, "stb");
    expect((await einloesen(token)).status).toBe(200);
    const audit = await database`select table_name, action, actor, old_value, new_value from audit_log
      where table_name in ('password_reset_links', 'password_changes', 'account') order by id`;
    expect(audit.map((row) => [row.table_name, row.action, row.actor])).toEqual([
      ["password_reset_links", "INSERT", ownerId],
      ["password_reset_links", "UPDATE", ownerId],
      ["password_reset_links", "INSERT", ownerId],
      ["password_reset_links", "UPDATE", "stb"],
      ["password_changes", "INSERT", "stb"],
    ]);
    expect(audit[1]!.new_value.revoked_at).not.toBeNull();
    expect(audit[3]!.new_value.redeemed_at).not.toBeNull();
    const text = JSON.stringify(await database`select * from audit_log`);
    for (const geheim of [zurueck.token, token, neu, await credential()]) expect(text).not.toContain(geheim);
  });

  it("prüft das Passwort und lässt den Link bei einem Fehler offen", async () => {
    const { token } = await zugang.createPasswordLink(ownerId, "stb");
    const kurz = await einloesen(token, "zu-kurz");
    expect(kurz.status).toBe(400);
    expect((await kurz.json()).message).toBe("Das Passwort braucht mindestens 12 Zeichen.");
    expect((await einloesen(token, "x".repeat(129))).status).toBe(400);
    expect((await request("/password-link", { password: neu })).status).toBe(400);
    expect((await einloesen("falsch")).status).toBe(400);
    // Ohne Eintrag für das Passwort rollt alles zurück, statt still einzulösen
    await database`delete from account where id = 'stb-pw'`;
    expect((await einloesen(token)).status).toBe(503);
    expect(await zugang.openPasswordLinks()).toHaveLength(1);
    expect(await database`select id from password_changes`).toEqual([]);
  });

  it("löst bei zwei gleichzeitigen Anfragen nur eine ein", async () => {
    const { token } = await zugang.createPasswordLink(ownerId, "stb");
    const antworten = await Promise.all([einloesen(token, "erstes-neues-passwort"), einloesen(token, "zweites-neues-passwort")]);
    expect(antworten.map((antwort) => antwort.status).sort()).toEqual([200, 400]);
    expect(await database`select id from password_changes`).toHaveLength(1);
  });

  it("Zurückziehen wartet auf ein laufendes Einlösen, statt es am Trigger scheitern zu lassen", async () => {
    await zugang.createPasswordLink(ownerId, "stb");
    // Eine Transaktion wie das Einlösen: Zeile des Kontos gesperrt, Link noch offen, eingelöst wird erst gleich
    const einloesung = database.begin(async (tx) => {
      await tx`select id from "user" where id = 'stb' for update`;
      await new Promise((resolve) => setTimeout(resolve, 300));
      await tx`update password_reset_links set redeemed_at = now() where user_id = 'stb'`;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const zurueck = zugang.revokePasswordLink(ownerId, "stb");
    const [eingeloest, zurueckgezogen] = await Promise.allSettled([einloesung, zurueck]);
    expect(eingeloest.status).toBe("fulfilled");
    expect(zurueckgezogen).toMatchObject({ status: "rejected", reason: { message: expect.stringMatching(/schon eingelöst oder zurückgezogen/) } });
    expect((await links())[0]).toMatchObject({ revoked_at: null });
  });

  it("die Datenbank lässt einen Link nur einlösen oder zurückziehen, nie löschen oder ändern", async () => {
    await zugang.createPasswordLink(ownerId, "stb");
    const [row] = await links();
    await expect(database`delete from password_reset_links`).rejects.toThrow(/nicht gelöscht/);
    await expect(database`update password_reset_links set expires_at = now() + interval '1 year'`).rejects.toThrow(/schon eingelöst/);
    await expect(database`update password_reset_links set user_id = ${ownerId}`).rejects.toThrow(/schon eingelöst/);
    await expect(database`update password_reset_links set redeemed_at = now(), revoked_at = now()`).rejects.toThrow(/schon eingelöst/);
    await database`update password_reset_links set revoked_at = now()`;
    await expect(database`update password_reset_links set redeemed_at = now()`).rejects.toThrow(new RegExp(`Link ${row!.id}`));
  });
});
