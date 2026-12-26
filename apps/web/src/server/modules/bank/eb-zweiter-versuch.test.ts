import { generateKeyPairSync } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { sperrtest } from "../../testdaten/test-banksperren.ts";

const ACTOR = "test-user";
const GIRO = { iban: "DE12500105170648489890", product: "Girokonto" };
const TAGESGELD = { iban: "DE02120300000000202051", product: "Tagesgeld" };
const OHNE_IBAN = { product: "Kreditkarte" };
const UEBERHOLT = "Diese Freigabe hat Haben nicht gespeichert, weil inzwischen ein neuerer Versuch begonnen hat.";
type Konto = { iban?: string; product: string };

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });

/** Nachgebaute Enable-Banking-API: Der Code nennt die Sitzung, `anhalten` hält ihr Einlösen bis zum Freigeben an */
function fakeApi() {
  const state = { konten: {} as Record<string, Konto[]>, states: [] as string[], beendet: [] as string[], angehalten: new Map<string, Promise<void>>() };
  const eingeloest: string[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input));
    const body = init?.body ? (JSON.parse(String(init.body)) as { state: string; code: string }) : undefined;
    if (pathname === "/aspsps") {
      const bank = (name: string) => ({ name, country: "DE", maximum_consent_validity: 90 * 86400, psu_types: ["business"] });
      return json({ aspsps: [bank("Testbank"), bank("Zweitbank")] });
    }
    if (pathname === "/auth") {
      state.states.push(body!.state);
      return json({ url: "https://bank.example/login", authorization_id: "a1" });
    }
    if (pathname === "/sessions") {
      eingeloest.push(body!.code);
      await state.angehalten.get(body!.code);
      const accounts = state.konten[body!.code]!.map((k) => ({
        uid: `${body!.code}-${k.product}`,
        account_id: k.iban ? { iban: k.iban } : {},
        identification_hash: `kennung-${k.product}`,
        product: k.product,
        currency: "EUR",
      }));
      return json({ session_id: `sitzung-${body!.code}`, access: { valid_until: "2099-12-31T00:00:00Z" }, accounts });
    }
    if (init?.method === "DELETE") {
      state.beendet.push(pathname.split("/").pop()!);
      return new Response(null, { status: 204 });
    }
    return json(pathname.endsWith("/balances") ? { balances: [] } : { transactions: [], continuation_key: null });
  }) as typeof fetch;
  /** Hält das Einlösen eines Codes an; zurück kommt, was es weiterlaufen lässt */
  function anhalten(code: string) {
    const tor = { oeffnen: () => {} };
    state.angehalten.set(code, new Promise<void>((resolve) => (tor.oeffnen = resolve)));
    return () => tor.oeffnen();
  }
  const angekommen = (code: string) => vi.waitFor(() => expect(eingeloest).toContain(code));
  return { fetchFn, state, eingeloest, anhalten, angekommen };
}

describe.skipIf(!testDatabaseUrl)("Freigabe über Enable Banking neben einem zweiten Versuch oder einem Abruf (Postgres, #4117)", () => {
  let bank: typeof import("./index.ts");
  let sql: postgres.Sql;
  const api = fakeApi();

  beforeAll(async () => {
    sql = await setupTestDb();
    const { privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    Object.assign(process.env, { ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: privateKey.replace(/\n/g, "\\n") });
    bank = await import("./index.ts");
    const { EnableBankingClient } = await import("@haben/import");
    bank.setEnableBankingClientFactory((o) => new EnableBankingClient({ ...o, fetch: api.fetchFn }));
  }, 30_000);

  beforeEach(async () => {
    await leeren(sql)`truncate bank_connections, import_sources, bank_transactions, bank_imports, bank_accounts cascade`;
    Object.assign(api.state, { konten: {}, states: [], beendet: [], angehalten: new Map() });
    api.eingeloest.length = 0;
  });

  afterAll(async () => {
    await sql?.end();
  });

  /** Startet das Verbinden und gibt zurück, was die Bank an `state` zurückleitet */
  async function starten(aspspName = "Testbank") {
    await bank.startConnection(ACTOR, { aspspName, country: "DE", psuType: "business" });
    return api.state.states.at(-1)!;
  }
  function einloesen(state: string, code: string, konten: Konto[]) {
    api.state.konten[code] = konten;
    return bank.completeConnection(ACTOR, { state, code });
  }
  const verbindungen = async () => (await bank.listConnections()).map((c) => ({ id: c.id, status: c.status }));
  const wartende = async () => (await sql`select id from bank_connections where status = 'wartet'`).length;
  /** Der Versuch begann vor mehr als einer Stunde, so lange gilt eine Rückleitung */
  const veralten = () => sql`update bank_connections set created_at = now() - interval '61 minutes'`;

  /** Eine Freigabe, die Haben gerade einlöst; `mittendrin` läuft, bevor die Bank die Sitzung liefert */
  async function waehrendDesEinloesens(konten: Konto[], mittendrin: () => Promise<unknown>) {
    const weiter = api.anhalten("erste");
    const erste = einloesen(await starten(), "erste", konten);
    // Ein Fehler darf nicht unbehandelt bleiben, solange der Test noch etwas anderes abwartet
    erste.catch(() => undefined);
    await api.angekommen("erste");
    try {
      await mittendrin();
    } finally {
      weiter();
    }
    return erste;
  }

  it.each([
    { fall: "ein Konto", konten: [GIRO], status: "aktiv" },
    { fall: "mehrere Konten", konten: [GIRO, TAGESGELD], status: "wahl" },
  ])("führt die erste Freigabe zu Ende, wenn ein zweiter Versuch beginnt: $fall", async ({ konten, status }) => {
    const erste = await waehrendDesEinloesens(konten, () => starten());
    expect(erste).toMatchObject({ ok: true, wahl: status === "wahl" });
    expect(await verbindungen()).toEqual([{ id: erste.connectionId, status }]);
    expect(api.state.beendet).toEqual([]);
    // Der zweite Versuch wartet weiter auf die Bank
    expect(await wartende()).toBe(1);
  });

  it("lässt danach auch den zweiten Versuch gelingen, er löst die erste Freigabe ab", async () => {
    const zweiter = { state: "" };
    await waehrendDesEinloesens([GIRO], async () => (zweiter.state = await starten()));
    const neu = await einloesen(zweiter.state, "zweite", [GIRO]);
    expect(await verbindungen()).toEqual([{ id: neu.connectionId, status: "aktiv" }]);
    expect(api.state.beendet).toEqual(["sitzung-erste"]);
  });

  it.each([
    { fall: "ein Konto", konten: [GIRO] },
    { fall: "mehrere Konten", konten: [GIRO, TAGESGELD] },
    { fall: "kein Konto mit IBAN", konten: [OHNE_IBAN] },
  ])("meldet einen neueren Versuch, der die erste Freigabe verworfen hat, und beendet ihre Sitzung: $fall", async ({ konten }) => {
    const erste = waehrendDesEinloesens(konten, async () => {
      await veralten();
      await starten();
    });
    await expect(erste).rejects.toThrow(UEBERHOLT);
    await expect(erste).rejects.toBeInstanceOf(bank.BankError);
    expect(await verbindungen()).toEqual([]);
    expect(api.state.beendet).toEqual(["sitzung-erste"]);
  });

  it.each([
    { fall: "ein Konto", konten: [GIRO], status: "aktiv" },
    { fall: "mehrere Konten", konten: [GIRO, TAGESGELD], status: "wahl" },
  ])("behält den zweiten Versuch, wenn er zuerst fertig wird: $fall", async ({ konten, status }) => {
    const zweite = { id: "" };
    const erste = waehrendDesEinloesens(konten, async () => {
      zweite.id = (await einloesen(await starten(), "zweite", konten)).connectionId;
    });
    await expect(erste).rejects.toThrow(UEBERHOLT);
    expect(await verbindungen()).toEqual([{ id: zweite.id, status }]);
    expect(api.state.beendet).toEqual(["sitzung-erste"]);
  });

  it("lässt die erste Freigabe stehen, wenn der zweite Versuch scheitert oder eine andere Bank betrifft", async () => {
    const erste = await waehrendDesEinloesens([GIRO], async () => {
      await bank.completeConnection(ACTOR, { state: await starten(), error: "access_denied", errorDescription: "Abgelehnt." });
      await einloesen(await starten("Zweitbank"), "andere", [TAGESGELD]);
    });
    expect(erste).toMatchObject({ ok: true });
    expect(await verbindungen()).toHaveLength(2);
    expect(api.state.beendet).toEqual([]);
  });

  it("räumt abgebrochene Versuche beim nächsten Start weg, eine liegen gebliebene Rückleitung nach einer Stunde", async () => {
    await starten();
    await starten();
    expect(await wartende()).toBe(1);
    // Wie nach einem Neustart mitten im Einlösen: `state` verbraucht, aber nie gespeichert
    await sql`update bank_connections set state = null`;
    await starten();
    expect(await wartende()).toBe(2);
    await sql`update bank_connections set created_at = now() - interval '61 minutes' where state is null`;
    await starten();
    expect(await wartende()).toBe(1);
  });

  it("beendet die Sitzung, wenn das Speichern scheitert", async () => {
    await sql`alter table bank_connections add constraint nicht_speicherbar check (status <> 'aktiv')`;
    try {
      await expect(einloesen(await starten(), "erste", [GIRO])).rejects.toThrow();
    } finally {
      await sql`alter table bank_connections drop constraint nicht_speicherbar`;
    }
    expect(api.state.beendet).toEqual(["sitzung-erste"]);
  });

  /** Beide warten auf die Zeile der alten Verbindung; wer sie zuerst bekommt, ist zuerst fertig */
  it.each(["Abruf", "Freigabe"])("Abruf und erneuerte Freigabe gelingen beide, wenn sie zugleich enden: zuerst %s", async (zuerst) => {
    const alt = await einloesen(await starten(), "alte", [GIRO]);
    const state = await starten();
    const ergebnis = { abruf: undefined as unknown, freigabe: undefined as unknown };
    const abruf = async () => (ergebnis.abruf = await bank.syncConnection(ACTOR, alt.connectionId));
    const freigabe = async () => (ergebnis.freigabe = await einloesen(state, "neue", [GIRO]));
    const [erster, zweiter] = zuerst === "Abruf" ? [abruf, freigabe] : [freigabe, abruf];
    const zeile = (halter: postgres.TransactionSql) => halter`select id from bank_connections where id = ${alt.connectionId} for update`;
    expect(await sperrtest(sql).gleichzeitig(zeile, erster, zweiter)).toEqual([]);
    expect(ergebnis).toMatchObject({ abruf: { error: null }, freigabe: { ok: true } });
    expect(await verbindungen()).toEqual([{ id: (ergebnis.freigabe as { connectionId: string }).connectionId, status: "aktiv" }]);
  });
});
