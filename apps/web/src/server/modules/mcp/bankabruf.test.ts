import { generateKeyPairSync } from "node:crypto";
import { type FintsTestbank, type FintsTestbankUmsatz, startFintsTestbank } from "@haben/import/fints-testbank";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leeren, setupTestDb, testDatabaseUrl } from "../../test-db.ts";
import { today } from "../../today.ts";
import { fakeEnableBanking, fakeStripe, fakeVivid, IBAN_EB } from "./test-bankabruf.ts";

/*
 * Bankabruf über den KI-Assistenten (#3886, Stufe 2) gegen eine nachgebaute FinTS-Bank und ein nachgebautes Enable Banking:
 * dasselbe Ergebnis wie „Jetzt abrufen“, nur mit eigenem Recht, und nie an einer TAN oder Ablehnung der Bank vorbei.
 */

const PRODUKT = "HABENTESTPRODUKT01";
const ACTOR = "test-user";
const IBAN_FINTS = "DE02120300000000202051";

describe.skipIf(!testDatabaseUrl)("KI-Assistent: Bankabruf (Postgres, #3886)", () => {
  let mcp: typeof import("./index.ts");
  let server: typeof import("./server.ts");
  let bank: typeof import("../bank/index.ts");
  let sql: postgres.Sql;
  let testbank: FintsTestbank;
  const umsaetze: Record<string, FintsTestbankUmsatz[]> = { [IBAN_FINTS]: [] };
  const eb = fakeEnableBanking();
  const vivid = fakeVivid();
  let bearer: string;

  type Scope = import("./index.ts").TokenScope;
  type Verbindung = { verbindung: string; weg: string; konten: string[]; abgerufen: boolean; neu: number; meldung: string; hinweise: string[]; link: string };
  type Antwort = { neu: number; verbindungen: Verbindung[] };

  beforeAll(async () => {
    sql = await setupTestDb();
    await sql`insert into "user"(id,name,email,role) values (${ACTOR}, 'Testinhaber', 'inhaber@example.de', 'inhaber')`;
    const { privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    });
    Object.assign(process.env, { FINTS_PRODUKT_ID: PRODUKT, ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: privateKey.replace(/\n/g, "\\n") });
    testbank = await startFintsTestbank({
      produktId: PRODUKT,
      bankname: "Testbank",
      konten: [{ iban: IBAN_FINTS, nummer: "0000202051", name: "Girokonto" }],
      umsaetze,
    });
    mcp = await import("./index.ts");
    server = await import("./server.ts");
    bank = await import("../bank/index.ts");
    const { setEnableBankingClientFactory } = await import("../bank/eb-zugang.ts");
    const { EnableBankingClient } = await import("@haben/import");
    setEnableBankingClientFactory((options) => new EnableBankingClient({ ...options, fetch: eb.fetchFn }));
    const { setVividClientFactory } = await import("../bank/vivid-abruf.ts");
    setVividClientFactory(() => vivid.client);
  }, 30_000);

  afterAll(async () => {
    await testbank?.schliessen();
    await sql?.end();
  });

  beforeEach(async () => {
    server.resetRateLimitForTests();
    Object.assign(testbank.zustand, { scaBeiAnmeldung: false, scaBeiUmsaetzen: false, freigegeben: false, nichtErreichbar: false });
    Object.assign(eb.zustand, { status: 200, abrufe: 0 });
    Object.assign(vivid.zustand, { abgelehnt: false, abrufe: 0 });
    umsaetze[IBAN_FINTS] = [{ tag: today(), betrag: "100,00", name: "Muster GmbH", zweck: "Rechnung RE-2026-0042", ref: "A1" }];
    await leeren(
      sql,
    )`truncate mcp_calls, mcp_tokens, abruf_laeufe, allocations, bank_transactions, bank_imports, bank_connections, fints_connections, vivid_connections, psp_connections,
      bank_accounts, journal_lines, journal_entries, company cascade`;
    await sql`insert into company (id, name, strasse, plz, ort, email, steuernummer, bundesland)
      values (1, 'Testfirma', 'Musterstraße 1', '93047', 'Regensburg', 'rechnung@example.com', '198/113/10010', 'BY')`;
    await mcp.setMcpEnabled(ACTOR, true);
    bearer = (await token(["haben:bankabruf"])).token;
  });

  const token = (scopes: Scope[]) => mcp.createMcpToken({ name: "Claude Code", days: 30, scopes }, new Date(), ACTOR);

  async function rpc(zugang: string, method: string, params: Record<string, unknown> = {}) {
    const request = new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${zugang}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return (await (await server.handleMcpRequest(request, mcp.BANKABRUF_TOOLS)).json()) as { result?: Record<string, unknown>; error?: { message: string } };
  }

  async function aufruf(args: Record<string, unknown> = {}, zugang = bearer): Promise<{ antwort: Antwort | null; fehler: string | null }> {
    const { result, error } = await rpc(zugang, "tools/call", { name: "bankumsaetze_abrufen", arguments: args });
    if (error) return { antwort: null, fehler: error.message };
    const { isError, content } = result as { isError?: boolean; content: { text: string }[] };
    return isError ? { antwort: null, fehler: content[0]!.text } : { antwort: JSON.parse(content[0]!.text) as Antwort, fehler: null };
  }

  /** Der Abruf der einzigen Verbindung */
  async function eine(args: Record<string, unknown> = {}): Promise<Verbindung> {
    const { antwort, fehler } = await aufruf(args);
    expect(fehler).toBeNull();
    expect(antwort!.verbindungen).toHaveLength(1);
    return antwort!.verbindungen[0]!;
  }

  /** Verbindet die Testbank; danach ist der erste Abruf lange genug her */
  async function fintsVerbinden(): Promise<string> {
    const wahl = await bank.fintsVerbinden(ACTOR, { blz: "12030000", url: testbank.url, benutzer: "max", pin: "12345" }, today());
    if (wahl.art !== "verfahren") throw new Error("Verfahren erwartet");
    expect(await bank.fintsFortsetzen(ACTOR, wahl.vorgang, { verfahren: 921 })).toMatchObject({ art: "fertig", ok: true });
    await gesternAbgerufen();
    return (await sql<{ id: string }[]>`select id from fints_connections`)[0]!.id;
  }

  async function ebVerbinden(): Promise<string> {
    await bank.startConnection(ACTOR, { aspspName: "Beispielbank", country: "DE", psuType: "business" });
    const { connectionId } = await bank.completeConnection(ACTOR, { state: eb.zustand.state, code: "code-1" });
    await gesternAbgerufen();
    return connectionId;
  }

  /** Verlegt alles bisher Abgerufene auf gestern, wie es am nächsten Tag aussähe */
  async function gesternAbgerufen() {
    await sql`update fints_connections set last_sync_at = now() - interval '1 day'`;
    await sql`update bank_connections set last_sync_at = now() - interval '1 day'`;
    await sql`update vivid_connections set last_sync_at = now() - interval '1 day'`;
    await sql`update psp_connections set last_sync_at = now() - interval '1 day'`;
    await leeren(sql)`truncate abruf_laeufe`;
    eb.zustand.abrufe = 0;
  }

  const NEU: FintsTestbankUmsatz = { tag: today(), betrag: "-49,99", name: "Telekom", zweck: "Telefon Dezember", ref: "A2" };
  const zeilen = () => sql`select booking_date, amount, counterparty_name, purpose from bank_transactions order by amount, purpose`;
  const fintsStatus = async () => (await sql<{ status: string }[]>`select status from fints_connections`)[0]!.status;
  const kontoId = async (iban: string) => (await sql<{ id: string }[]>`select id from bank_accounts where iban = ${iban}`)[0]!.id;

  it("zeigt und erlaubt den Abruf nur mit haben:bankabruf", async () => {
    await fintsVerbinden();
    const anfragen = testbank.zustand.anfragen.length;
    for (const scopes of [["haben:lesen"], ["haben:lesen", "haben:entwuerfe"], ["rechnungen:entwuerfe", "haben:lesen"]] satisfies Scope[][]) {
      const ohne = (await token(scopes)).token;
      const liste = (await rpc(ohne, "tools/list")).result!.tools as { name: string }[];
      expect(liste.map((t) => t.name)).not.toContain("bankumsaetze_abrufen");
      expect((await aufruf({}, ohne)).antwort).toBeNull();
    }
    expect(testbank.zustand.anfragen).toHaveLength(anfragen);

    const mit = (await rpc(bearer, "tools/list")).result!.tools as { name: string; annotations: object; inputSchema: { properties: object } }[];
    const werkzeug = mit.find((t) => t.name === "bankumsaetze_abrufen")!;
    expect(werkzeug.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: true });
    // Kein Feld, in das ein Assistent PIN, TAN oder Zugangsdaten schreiben könnte
    expect(Object.keys(werkzeug.inputSchema.properties)).toEqual(["kontoId"]);
    expect((await aufruf({ tan: "123456" })).fehler).not.toBeNull();
    // Das Recht liest mit, legt aber keine Entwürfe an
    expect(mit.map((t) => t.name)).toContain("bankumsaetze_ohne_zuordnung");
    expect(mit.map((t) => t.name).filter((name) => name.includes("entwurf"))).toEqual([]);
  });

  it("FinTS: holt dieselben Umsätze wie „Jetzt abrufen“ und steht mit dem Token in den Protokollen", async () => {
    const vonHand = await fintsVerbinden();
    umsaetze[IBAN_FINTS]!.push(NEU);
    expect(await bank.fintsAbrufen(ACTOR, vonHand, today())).toMatchObject({ art: "fertig", ok: true, neu: 1 });
    const erwartet = await zeilen();
    expect(erwartet).toHaveLength(2);

    await leeren(sql)`truncate bank_transactions, bank_imports, fints_connections, bank_accounts cascade`;
    umsaetze[IBAN_FINTS]!.pop();
    await fintsVerbinden();
    umsaetze[IBAN_FINTS]!.push(NEU);
    const konto = await kontoId(IBAN_FINTS);
    expect(await eine()).toEqual({
      verbindung: "Testbank",
      weg: "FinTS",
      konten: [expect.any(String)],
      abgerufen: true,
      neu: 1,
      meldung: "1 neuer Umsatz.",
      hinweise: [],
      link: `http://localhost:3000/bank?konto=${konto}`,
    });
    expect(await zeilen()).toEqual(erwartet);

    expect(await sql`select ausloeser, ergebnis, neue_umsaetze from abruf_laeufe`).toEqual([{ ausloeser: "hand", ergebnis: "ok", neue_umsaetze: 1 }]);
    const [eintrag] = await sql<{ actor: string }[]>`select actor from audit_log where table_name = 'bank_transactions' order by id desc limit 1`;
    expect(eintrag!.actor).toMatch(/^api:[0-9a-f-]{36}:Claude Code$/);
    expect(await sql`select tool, ok from mcp_calls`).toEqual([{ tool: "bankumsaetze_abrufen", ok: true }]);
  });

  it("FinTS: verlangt die Bank eine TAN, nennt er Grund und Link, fragt die Bank nicht noch einmal, und Haben macht weiter", async () => {
    const id = await fintsVerbinden();
    umsaetze[IBAN_FINTS]!.push(NEU);
    testbank.zustand.scaBeiUmsaetzen = true;
    const erst = await eine();
    expect(erst).toMatchObject({ abgerufen: false, neu: 0, link: `http://localhost:3000/bank?konto=${await kontoId(IBAN_FINTS)}` });
    expect(erst.meldung).toContain("Die Bank verlangt eine TAN");
    expect(await fintsStatus()).toBe("tan");

    const anfragen = testbank.zustand.anfragen.length;
    expect(await eine()).toMatchObject({ abgerufen: false, meldung: expect.stringContaining("„Jetzt abrufen“") });
    expect(testbank.zustand.anfragen).toHaveLength(anfragen);

    testbank.zustand.freigegeben = true;
    const tan = await bank.fintsAbrufen(ACTOR, id, today());
    if (tan.art !== "tan") throw new Error("TAN erwartet");
    expect(await bank.fintsFortsetzen(ACTOR, tan.vorgang, {})).toMatchObject({ art: "fertig", ok: true, neu: 1 });
  });

  it("FinTS: eine offene TAN-Abfrage im Browser bleibt gültig, auch wenn der Assistent dazwischen abruft", async () => {
    const id = await fintsVerbinden();
    umsaetze[IBAN_FINTS]!.push(NEU);
    testbank.zustand.scaBeiUmsaetzen = true;
    const tan = await bank.fintsAbrufen(ACTOR, id, today());
    if (tan.art !== "tan") throw new Error("TAN erwartet");
    expect(await fintsStatus()).toBe("aktiv");

    const anfragen = testbank.zustand.anfragen.length;
    expect(await eine()).toMatchObject({ abgerufen: false, meldung: expect.stringContaining("gerade eine TAN-Abfrage") });
    expect(testbank.zustand.anfragen).toHaveLength(anfragen);

    testbank.zustand.freigegeben = true;
    expect(await bank.fintsFortsetzen(ACTOR, tan.vorgang, {})).toMatchObject({ art: "fertig", ok: true, neu: 1 });
  });

  it("FinTS: nach einer Ablehnung der Bank versucht er es nicht weiter, damit sie den Zugang nicht sperrt", async () => {
    await fintsVerbinden();
    await sql`update fints_connections set status = 'fehler', last_error = 'PIN ungültig.'`;
    const anfragen = testbank.zustand.anfragen.length;
    expect(await eine()).toMatchObject({ abgerufen: false, meldung: expect.stringContaining("„Zugang ändern“") });
    expect(testbank.zustand.anfragen).toHaveLength(anfragen);
  });

  it("fragt eine Bank erst nach zehn Minuten wieder, auch nach einem gescheiterten Abruf", async () => {
    await fintsVerbinden();
    testbank.zustand.nichtErreichbar = true;
    expect(await eine()).toMatchObject({ abgerufen: false, meldung: expect.stringMatching(/503/) });
    testbank.zustand.nichtErreichbar = false;
    const anfragen = testbank.zustand.anfragen.length;
    expect(await eine()).toMatchObject({ abgerufen: false, meldung: expect.stringContaining("keine 10 Minuten her") });
    expect(testbank.zustand.anfragen).toHaveLength(anfragen);

    await gesternAbgerufen();
    expect(await eine()).toMatchObject({ abgerufen: true });
    expect(await eine()).toMatchObject({ abgerufen: false, meldung: expect.stringContaining("keine 10 Minuten her") });
  });

  it("lehnt einen zweiten Aufruf ab, solange der erste läuft", async () => {
    await fintsVerbinden();
    const antworten = await Promise.all([aufruf(), aufruf()]);
    expect(antworten.map((a) => a.fehler).filter(Boolean)).toEqual([expect.stringContaining("ruft gerade schon Umsätze ab")]);
    expect(await sql`select count(*)::int as n from abruf_laeufe`).toEqual([{ n: 1 }]);
  });

  it("Enable Banking: ruft ab wie „Jetzt abrufen“ und meldet eine abgelaufene Zustimmung mit Link", async () => {
    await ebVerbinden();
    const konto = await kontoId(IBAN_EB);
    const vorher = await zeilen();
    expect(vorher).toHaveLength(1);
    expect(await eine()).toMatchObject({ verbindung: "Beispielbank", weg: "Enable Banking", abgerufen: true, neu: 0, meldung: "0 neue Umsätze." });
    expect(await zeilen()).toEqual(vorher);

    await gesternAbgerufen();
    eb.zustand.status = 401;
    expect(await eine()).toMatchObject({
      abgerufen: false,
      meldung: expect.stringContaining("Zustimmung ist vermutlich abgelaufen"),
      link: `http://localhost:3000/bank?konto=${konto}`,
    });
    const { abrufe } = eb.zustand;
    expect(await eine()).toMatchObject({ abgerufen: false, meldung: expect.stringContaining("„Neu anmelden“") });
    expect(eb.zustand.abrufe).toBe(abrufe);
  });

  it("Vivid: ruft ab wie „Jetzt abrufen“ und versucht es mit einem abgelehnten Schlüssel nicht weiter", async () => {
    await bank.vividVerbinden(ACTOR, { apiKey: "vivid_sk_v1_testschluessel" });
    const vonHand = await zeilen();
    expect(vonHand).toHaveLength(1);
    await leeren(sql)`truncate bank_transactions, bank_imports cascade`;
    await gesternAbgerufen();
    expect(await eine()).toMatchObject({ verbindung: "Vivid", weg: "Vivid Business API", abgerufen: true, neu: 1, meldung: "1 neuer Umsatz." });
    expect(await zeilen()).toEqual(vonHand);

    await gesternAbgerufen();
    vivid.zustand.abgelehnt = true;
    expect(await eine()).toMatchObject({ abgerufen: false, neu: 0 });
    await gesternAbgerufen();
    const { abrufe } = vivid.zustand;
    expect(await eine()).toMatchObject({ abgerufen: false, meldung: expect.stringContaining("neuen") });
    expect(vivid.zustand.abrufe).toBe(abrufe);
  });

  it("Zahlungsdienstleister: ruft Stripe ab und nennt den Grund, wenn der Anbieter den Schlüssel ablehnt", async () => {
    const psp = await import("../zahlungsdienstleister/index.ts");
    const stripe = fakeStripe();
    psp.setStripeClientFactory(() => stripe.client);
    await psp.speichereVerbindung(ACTOR, { provider: "stripe", name: "Stripe", eingabe: { apiKey: "rk_live_abcdefghijklmnop" }, fetchFrom: "2019-01-01" });
    const erst = await eine();
    expect(erst).toMatchObject({ verbindung: "Stripe", weg: "Zahlungsdienstleister", abgerufen: true });
    expect(await sql`select count(*)::int as n from bank_transactions`).toEqual([{ n: erst.neu }]);
    expect(erst.neu).toBeGreaterThan(0);

    await gesternAbgerufen();
    stripe.zustand.abgelehnt = true;
    const { abgerufen, neu, meldung } = await eine();
    expect({ abgerufen, neu }).toEqual({ abgerufen: false, neu: 0 });
    // Dieselbe Meldung, die Haben an der Verbindung zeigt
    expect(await sql`select last_error from psp_connections`).toEqual([{ last_error: meldung }]);
    expect(meldung).toContain("401");
  });

  it("ruft ohne kontoId alle Verbindungen ab, FinTS zuletzt, mit kontoId nur die eine; ein Fehler hält die übrigen nicht auf", async () => {
    await ebVerbinden();
    await fintsVerbinden();
    umsaetze[IBAN_FINTS]!.push(NEU);
    eb.zustand.status = 500;
    const { antwort } = await aufruf();
    expect(antwort!.neu).toBe(1);
    expect(antwort!.verbindungen.map((v) => [v.weg, v.abgerufen])).toEqual([
      ["Enable Banking", false],
      ["FinTS", true],
    ]);

    await gesternAbgerufen();
    expect(await eine({ kontoId: await kontoId(IBAN_FINTS) })).toMatchObject({ weg: "FinTS", abgerufen: true });
    expect(eb.zustand.abrufe).toBe(0);
  });

  it("sagt, wenn es nichts abzurufen gibt", async () => {
    expect((await aufruf()).fehler).toContain("Haben hat keine Verbindung");
    const [konto] = await sql<{ id: string }[]>`insert into bank_accounts (name, iban) values ('Sparbuch', 'DE75512108001245126199') returning id`;
    const { fehler } = await aufruf({ kontoId: konto!.id });
    expect(fehler).toContain("Dieses Konto hat keine Verbindung");
    expect(fehler).toContain("http://localhost:3000/bank");
  });
});
