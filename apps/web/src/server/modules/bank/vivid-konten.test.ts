import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { vividZugaenge } from "../../../lib/kontenkarten-zugaenge.ts";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { fakeVivid, konto, umsatz, zeit } from "./test-vivid.ts";

/* Ein Vivid-Zugang mit mehreren Konten (#2478): Jedes Konto hat seine Zeile unter Verbindungen, mit seinem eigenen Fehler */

const ACTOR = "test-user";
const IBAN_HAUPT = "DE89370400440532013000";
const IBAN_RUECKLAGE = "DE02120300000000202051";
const NICHT_GEFUNDEN = "Vivid hat die Anfrage abgelehnt (HTTP 404, not_found).";

describe.skipIf(!testDatabaseUrl)("Vivid-Zugang mit mehreren Konten (Postgres)", () => {
  let vivid: typeof import("./vivid.ts");
  let abruf: typeof import("./vivid-abruf.ts");
  let konflikte: typeof import("./import-konflikt.ts");
  let VividApiError: typeof import("@haben/import").VividApiError;
  let sql: postgres.Sql;
  const api = fakeVivid([
    konto("konto-haupt", IBAN_HAUPT, "Hauptkonto"),
    konto("konto-ruecklage", IBAN_RUECKLAGE, "Rücklage"),
    konto("konto-usd", "DE75512108001245126199", "Dollar", "USD"),
  ]);

  const einUmsatz = (id: string, tag: string, amount: string) => umsatz(id, tag, amount, { account_id: "konto-haupt" });
  const WEITERE = [einUmsatz("h-2", "2026-11-19", "-8.00"), einUmsatz("h-3", "2026-11-20", "-4.00")];
  const anzahl = async (iban: string) => {
    const [zeile] = await sql`select count(*)::int as n from bank_transactions t join bank_accounts a on a.id = t.bank_account_id where a.iban = ${iban}`;
    return zeile!.n as number;
  };
  /** Fehler je Konto, wie ihn die Zeile unter Verbindungen zeigt */
  const fehlerJeZeile = async () => {
    const [verbindung] = await vivid.listVividConnections();
    const zugaenge = vividZugaenge([verbindung!], []);
    return Object.fromEntries(verbindung!.accounts.map((a) => [a.uid, zugaenge.find((z) => z.bankAccountId === a.bankAccountId)?.fehler]));
  };
  const abrufen = async (tag: string) => {
    const [verbindung] = await vivid.listVividConnections();
    return abruf.vividAbrufen(ACTOR, verbindung!.id, zeit(tag));
  };
  /** Konten im Abrufprotokoll des letzten Laufs: geholt mit der Zahl neuer Umsätze oder offen (#4221) */
  const imProtokoll = async () => {
    const [lauf] = await sql`select bezug from abruf_laeufe order by id desc limit 1`;
    return (lauf!.bezug as { art: string; kontoName: string; neu?: number }[]).map((b) => [b.art, b.kontoName, b.neu ?? null]);
  };
  const NUR_HAUPT_GEHOLT = [
    ["konto", "Geschäftskonto", 1],
    ["konto_offen", "Vivid Rücklage …2051", null],
  ];
  const stand = async () => {
    const [verbindung] = await vivid.listVividConnections();
    return Object.fromEntries(verbindung!.accounts.map((a) => [a.uid, a.syncedTo]));
  };

  beforeAll(async () => {
    sql = await setupTestDb();
    vivid = await import("./vivid.ts");
    abruf = await import("./vivid-abruf.ts");
    konflikte = await import("./import-konflikt.ts");
    ({ VividApiError } = await import("@haben/import"));
    abruf.setVividClientFactory((o) => api.client(o.apiKey));
    await sql`insert into bank_accounts (name, iban) values ('Geschäftskonto', ${IBAN_HAUPT})`;
    api.state.transactions = { "konto-haupt": [einUmsatz("h-1", "2026-11-10", "-12.50")], "konto-ruecklage": [] };
  }, 120_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(() => {
    api.state.abgelehnt = null;
    api.state.fehlerAmKonto = {};
  });

  it("ordnet jedes Konto in Euro über die IBAN zu, legt das fehlende an und nimmt das in Fremdwährung nicht auf", async () => {
    const ergebnis = await vivid.vividVerbinden(ACTOR, { apiKey: "vivid_sk_v1_konten" }, zeit("2026-11-18"));
    expect(ergebnis).toMatchObject({ ok: true, neu: 1 });
    expect(ergebnis.hinweise).toContain("1 Konten in Fremdwährung (USD) werden nicht abgerufen, Haben bucht nur in Euro.");
    const konten = await sql`select id, name, iban from bank_accounts order by name`;
    expect(konten.map((k) => [k.name, k.iban])).toEqual([
      ["Geschäftskonto", IBAN_HAUPT],
      ["Vivid Rücklage …2051", IBAN_RUECKLAGE],
    ]);
    const [verbindung] = await vivid.listVividConnections();
    expect(verbindung!.accounts.map((a) => [a.uid, a.bankAccountId, a.name])).toEqual([
      ["konto-haupt", konten[0]!.id, "Geschäftskonto"],
      ["konto-ruecklage", konten[1]!.id, "Vivid Rücklage …2051"],
    ]);
    expect(await fehlerJeZeile()).toEqual({ "konto-haupt": null, "konto-ruecklage": null });
  });

  it("ein Fehler hält nur sein Konto an und steht nur an dessen Zeile", async () => {
    api.state.fehlerAmKonto["konto-ruecklage"] = new VividApiError(NICHT_GEFUNDEN, 404, "not_found", "/api/v1/transactions/list");
    api.state.transactions["konto-haupt"]!.push(WEITERE[0]!);
    expect(await abrufen("2026-11-20")).toMatchObject({ ok: false, neu: 1, meldung: `Vivid Rücklage …2051: ${NICHT_GEFUNDEN}` });
    expect(await imProtokoll()).toEqual(NUR_HAUPT_GEHOLT);
    expect(await anzahl(IBAN_HAUPT)).toBe(2);
    expect(await stand()).toEqual({ "konto-haupt": "2026-11-20", "konto-ruecklage": "2026-11-18" });
    expect(await fehlerJeZeile()).toEqual({ "konto-haupt": null, "konto-ruecklage": NICHT_GEFUNDEN });
  });

  it("gespeichert wird die Meldung wie im Abrufprotokoll: ohne den Schlüssel und gekürzt", async () => {
    const schluessel = "vivid_sk_v1_wiederholt";
    const meldung = `HTTP 400 (${schluessel} ${"x".repeat(10_000)})`;
    const gespeichert = async () => {
      const [zeile] = await sql`select last_error as verbindung, accounts from vivid_connections`;
      const texte = [zeile!.verbindung, ...zeile!.accounts.map((a: { lastError?: string }) => a.lastError)].filter(Boolean) as string[];
      return { anzahl: texte.length, mitSchluessel: texte.some((x) => x.includes(schluessel)), laengster: Math.max(...texte.map((x) => x.length)) };
    };
    api.state.fehlerAmKonto["konto-ruecklage"] = new VividApiError(meldung, 400, null, "/api/v1/transactions/list");
    await abrufen("2026-11-20");
    expect(await gespeichert()).toEqual({ anzahl: 2, mitSchluessel: false, laengster: expect.toSatisfy((n: number) => n < 5000) });
    api.state.abgelehnt = new VividApiError(meldung, 400, null, "/api/v1/accounts/current/list");
    await abrufen("2026-11-20");
    expect(await gespeichert()).toEqual({ anzahl: 3, mitSchluessel: false, laengster: expect.toSatisfy((n: number) => n < 5000) });
  });

  it("auch wenn Vivid ein Konto nicht mehr nennt; der nächste gelungene Abruf nimmt den Fehler weg", async () => {
    const alle = api.state.accounts;
    api.state.accounts = alle.filter((k) => k.id !== "konto-ruecklage");
    await abrufen("2026-11-20");
    expect(await fehlerJeZeile()).toEqual({
      "konto-haupt": null,
      "konto-ruecklage":
        "Vivid nennt das Konto nicht mehr (geschlossen oder für diesen Schlüssel nicht sichtbar). Leg es unter Einstellungen › Bank mit ⋯ still oder trag dort mit „Zugang ändern“ einen Schlüssel ein, der es freigibt.",
    });
    api.state.accounts = alle;
    expect(await abrufen("2026-11-20")).toMatchObject({ ok: true });
    expect(await fehlerJeZeile()).toEqual({ "konto-haupt": null, "konto-ruecklage": null });
  });

  it("ein abgelehnter Schlüssel und ein Ausfall von Vivid stehen an jeder Zeile des Zugangs", async () => {
    for (const fehler of [
      new VividApiError(
        "Vivid hat gerade eine Störung (HTTP 503, service_unavailable). Versuche es später noch einmal.",
        503,
        "service_unavailable",
        "/api/v1/accounts/current/list",
      ),
      new VividApiError("Der API-Schlüssel ist abgelaufen.", 401, "key_expired", "/api/v1/accounts/current/list"),
    ]) {
      api.state.abgelehnt = fehler;
      await abrufen("2026-11-20");
      expect(await fehlerJeZeile()).toEqual({ "konto-haupt": fehler.message, "konto-ruecklage": fehler.message });
    }
  });

  it("lehnt Vivid den Schlüssel erst beim zweiten Konto ab, bleibt der Abruf des ersten gespeichert", async () => {
    const abgelehnt = new VividApiError("Der API-Schlüssel ist abgelaufen.", 401, "key_expired", "/api/v1/transactions/list");
    api.state.fehlerAmKonto["konto-ruecklage"] = abgelehnt;
    api.state.transactions["konto-haupt"]!.push(WEITERE[1]!);
    expect(await abrufen("2026-11-21")).toMatchObject({ ok: false, neu: 1 });
    expect(await imProtokoll()).toEqual(NUR_HAUPT_GEHOLT);
    expect(await anzahl(IBAN_HAUPT)).toBe(3);
    expect(await stand()).toEqual({ "konto-haupt": "2026-11-21", "konto-ruecklage": "2026-11-20" });
    expect(await fehlerJeZeile()).toEqual({ "konto-haupt": abgelehnt.message, "konto-ruecklage": abgelehnt.message });
  });

  it("ein neuer Schlüssel ersetzt den abgelehnten: dieselben Konten, derselbe Stand, kein Umsatz doppelt", async () => {
    const [alt] = await vivid.listVividConnections();
    expect(await vivid.vividVerbinden(ACTOR, { apiKey: "vivid_sk_v1_neu" }, zeit("2026-11-21"))).toMatchObject({
      ok: true,
      neu: 0,
      meldung: "Vivid-Zugang geändert: 0 neue Umsätze.",
    });
    const verbindungen = await vivid.listVividConnections();
    expect(verbindungen).toHaveLength(1);
    expect(verbindungen[0]!.id).not.toBe(alt!.id);
    expect(verbindungen[0]!.accounts.map((a) => a.bankAccountId)).toEqual(alt!.accounts.map((a) => a.bankAccountId));
    expect(await anzahl(IBAN_HAUPT)).toBe(3);
    expect(await fehlerJeZeile()).toEqual({ "konto-haupt": null, "konto-ruecklage": null });
  });

  it("ein Konflikt ist kein Fehlschlag: Die Zeile zeigt ihn als „Konflikt“ aus dem Importprotokoll", async () => {
    api.state.transactions["konto-haupt"] = [einUmsatz("h-1", "2026-11-10", "-13.00"), ...WEITERE];
    expect(await abrufen("2026-11-22")).toMatchObject({ ok: false });
    expect(await fehlerJeZeile()).toEqual({ "konto-haupt": null, "konto-ruecklage": null });
    const [verbindung] = await vivid.listVividConnections();
    expect((await konflikte.openConflicts()).map((k) => k.bankAccountId)).toEqual([verbindung!.accounts[0]!.bankAccountId]);
  });

  it("ein stillgelegtes Konto wird nicht abgerufen und meldet sich beim Wiederaufnehmen ohne alten Fehler", async () => {
    api.state.transactions["konto-haupt"] = [einUmsatz("h-1", "2026-11-10", "-12.50"), ...WEITERE];
    api.state.fehlerAmKonto["konto-ruecklage"] = new VividApiError(NICHT_GEFUNDEN, 404, "not_found", "/api/v1/transactions/list");
    await abrufen("2026-11-22");
    await sql`update bank_accounts set closed_on = '2026-11-22' where iban = ${IBAN_RUECKLAGE}`;
    expect((await vivid.listVividConnections())[0]!.accounts.map((a) => a.ohneAbruf)).toEqual([false, true]);
    expect(await abrufen("2026-11-23")).toMatchObject({ ok: true });
    expect(await fehlerJeZeile()).toEqual({ "konto-haupt": null, "konto-ruecklage": null });
  });

  it("eine Ablehnung, die kein Konflikt ist, steht an der Zeile, etwa nachdem Vivid dem Konto eine neue IBAN gegeben hat", async () => {
    api.state.accounts = api.state.accounts.map((k) => (k.id === "konto-haupt" ? konto("konto-haupt", "DE39500105175407324924", "Hauptkonto") : k));
    expect(await vivid.vividVerbinden(ACTOR, { apiKey: "vivid_sk_v1_iban" }, zeit("2026-11-24"))).toMatchObject({ ok: false, neu: 0 });
    expect(await fehlerJeZeile()).toEqual({
      "konto-haupt": "Die Quelle des Abrufs ist schon mit einem anderen Konto verbunden.",
      "konto-ruecklage": null,
    });
    expect((await stand())["konto-haupt"]).toBeNull();
  });
});
