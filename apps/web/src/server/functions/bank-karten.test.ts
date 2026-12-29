import { addDays } from "@haben/core";
import { EnableBankingClient } from "@haben/import";
import { generateKeyPairSync } from "node:crypto";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loesungFuer } from "../../lib/verbindungen.ts";
import { leeren, setupTestDb, testDatabaseUrl } from "../test-db.ts";
import { today } from "../today.ts";

/*
 * Was Karte und Zeile eines Kontos nach einem Abruf über Enable Banking zeigen: Ein gescheiterter Abruf steht als „Fehlgeschlagen“ an
 * jedem Konto, das er nicht geholt hat, ein Konflikt weiter als „Konflikt“.
 */

const ACTOR = "test-user";
const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const ZUGANG = "access_token=geheim123456";
const IBAN = { a: "DE12500105170648489890", b: "DE02120300000000202051" };

const GRUND = {
  400: "Enable Banking hat die Anfrage abgelehnt (HTTP 400).",
  408: "Enable Banking antwortet gerade nicht (HTTP 408). Versuche es später noch einmal.",
  503: "Enable Banking hat gerade eine Störung (HTTP 503). Versuche es später noch einmal.",
};
const gescheitert = (status: keyof typeof GRUND) => `Fehlgeschlagen: ${GRUND[status]}`;
/** Fremder Text kommt nur noch über einen Netzwerkfehler an das Konto, der Text einer Antwort nicht */
const NICHT_ERREICHBAR = "Enable Banking nicht erreichbar: ";
const ohneAntwort = (text: string) => `Fehlgeschlagen: ${NICHT_ERREICHBAR}${text}`;

const umsatz = (betrag: string) => ({
  entry_reference: "r1",
  status: "BOOK",
  transaction_amount: { currency: "EUR", amount: betrag },
  credit_debit_indicator: "DBIT",
  booking_date: addDays(today(), -3),
  creditor: { name: "Bäckerei" },
  remittance_information: ["Einkauf"],
});

describe.skipIf(!testDatabaseUrl)("Karten nach einem Abruf über Enable Banking (Postgres)", () => {
  let sql: postgres.Sql;
  let bank: typeof import("../modules/bank/index.ts");
  let karten: typeof import("./bank-karten.ts");
  /** HTTP-Status, mit dem die Umsätze eines Kontos scheitern, oder der Text eines Netzwerkfehlers */
  const stoerung = new Map<string, number | string>();
  const umsaetze = new Map<string, ReturnType<typeof umsatz>[]>();

  const antworten = (async (url: string) => {
    const [, , uid = "", art] = new URL(url).pathname.split("/");
    const fehler = art === "transactions" ? stoerung.get(uid) : undefined;
    if (typeof fehler === "string") throw new TypeError(fehler);
    if (fehler) return Response.json({ code: fehler, message: `Störung ${ZUGANG}` }, { status: fehler });
    return Response.json(art === "transactions" ? { transactions: umsaetze.get(uid) ?? [] } : { balances: [] });
  }) as unknown as typeof fetch;

  beforeAll(async () => {
    sql = await setupTestDb();
    Object.assign(process.env, { ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: "unbenutzt" });
    bank = await import("../modules/bank/index.ts");
    karten = await import("./bank-karten.ts");
    bank.setEnableBankingClientFactory((o) => new EnableBankingClient({ ...o, privateKey, fetch: antworten, sleep: async () => {} }));
  }, 60_000);

  afterAll(async () => {
    await sql?.end();
  });

  beforeEach(async () => {
    stoerung.clear();
    umsaetze.clear();
    await leeren(sql)`truncate abruf_laeufe, import_sources, bank_connections, bank_transactions, bank_imports, bank_accounts cascade`;
  });

  /** Zwei schon abgerufene Konten: Ein Folgeabruf hat keinen kürzeren Zeitraum, auf den er ausweichen könnte */
  async function verbinden(): Promise<string> {
    const { encrypt } = await import("../crypto.ts");
    const accounts = [];
    for (const [uid, iban] of Object.entries(IBAN)) {
      const konto = await bank.createAccount(ACTOR, { name: uid, iban, purpose: "geschaeft" });
      accounts.push({ uid, iban, name: uid, bankAccountId: konto.id, syncedTo: addDays(today(), -1), identificationHash: `hash-${uid}` });
    }
    const [verbindung] = await sql`insert into bank_connections (aspsp_name, aspsp_country, psu_type, status, ciphertext, accounts, valid_until)
      values ('Testbank', 'DE', 'business', 'aktiv', ${encrypt(Buffer.from("sitzung"))}, ${JSON.stringify(accounts)}::jsonb, '2099-12-31') returning id`;
    return verbindung!.id;
  }

  /** Status je Konto, bei „Fehlgeschlagen“ mit dem Grund, wie die Zeile unter „Verbindungen“ ihn zeigt */
  async function stand() {
    const { karten: alle } = (await karten.abrufUndKarten(await bank.listAccounts())).karten;
    return Object.fromEntries(alle.map((k) => [k.name, k.status?.text === "Fehlgeschlagen" ? `${k.status.text}: ${k.fehler}` : (k.status?.text ?? null)]));
  }

  it("ein planmäßiger Abruf, der an der ganzen Verbindung scheitert, steht an jedem Konto, bis der nächste gelingt", async () => {
    const id = await verbinden();
    stoerung.set("a", 503);
    expect((await bank.runDueBankSyncs(new Date())).errors).toHaveLength(1);
    expect(await stand()).toEqual({ a: gescheitert(503), b: gescheitert(503) });

    stoerung.clear();
    expect((await bank.syncConnection(ACTOR, id)).error).toBeNull();
    expect(await stand()).toEqual({ a: null, b: null });
  });

  it("neben „Fehlgeschlagen“ steht, wann zuletzt Umsätze kamen, nicht der gescheiterte Lauf", async () => {
    const id = await verbinden();
    const zeiten = async () => (await karten.abrufUndKarten(await bank.listAccounts())).karten.karten.map((k) => k.quelle);
    await bank.syncConnection(ACTOR, id);
    const zuletzt = await zeiten();
    expect(zuletzt).toEqual([expect.stringMatching(/^Abruf · heute/), expect.stringMatching(/^Abruf · heute/)]);

    stoerung.set("a", 503);
    expect((await bank.runDueBankSyncs(new Date(Date.now() + 2 * 86_400_000))).errors).toHaveLength(1);
    expect(await zeiten()).toEqual(zuletzt);
  });

  it.each([408, 400] as const)("HTTP %i hält nur ein Konto an und steht nur dort", async (status) => {
    const id = await verbinden();
    stoerung.set("a", status);
    await bank.syncConnection(ACTOR, id);
    expect(await stand()).toEqual({ a: gescheitert(status), b: null });
  });

  it("ein Konto, das der Lauf vor dem Ausfall noch geholt hat, meldet keinen Fehler", async () => {
    const id = await verbinden();
    stoerung.set("b", 503);
    await bank.syncConnection(ACTOR, id);
    expect(await stand()).toEqual({ a: null, b: gescheitert(503) });
  });

  it("Zugangsdaten stehen nicht am Konto, weder aus der Antwort noch aus einem Netzwerkfehler", async () => {
    const id = await verbinden();
    stoerung.set("a", 408).set("b", 503);
    await bank.syncConnection(ACTOR, id);
    expect(await stand()).toEqual({ a: gescheitert(408), b: gescheitert(503) });

    stoerung.delete("a");
    stoerung.set("b", `Störung ${ZUGANG}`);
    await bank.syncConnection(ACTOR, id);
    expect(await stand()).toEqual({ a: null, b: ohneAntwort("Störung access_token: [entfernt]") });
  });

  it("ein halbes Zeichen im Fehlertext, das jsonb nicht annimmt, hält das Speichern des Abrufstands nicht auf", async () => {
    const id = await verbinden();
    stoerung.set("a", "Wartung \ud83d");
    expect((await bank.runDueBankSyncs(new Date())).errors).toHaveLength(1);
    expect(await stand()).toEqual({ a: ohneAntwort("Wartung \ufffd"), b: ohneAntwort("Wartung \ufffd") });
    // Der Fehlschlag zählt als Abruf: Der nächste stündliche Lauf fragt die Bank nicht noch einmal
    expect(await bank.runDueBankSyncs(new Date())).toMatchObject({ synced: 0, errors: [] });

    stoerung.set("a", 403);
    await bank.syncConnection(ACTOR, id);
    expect(await stand()).toEqual({ a: "Abgelaufen", b: "Abgelaufen" });
  });

  it("ein langer Fehlertext steht am Konto gekürzt, auch wenn die Grenze ein Zeichen aus zwei Codeeinheiten trifft", async () => {
    const id = await verbinden();
    // 300 Zeichen: 298 vor dem Zeichen, seine erste Hälfte und „…“
    const davor = "x".repeat(298 - NICHT_ERREICHBAR.length);
    stoerung.set("a", `${davor}\u{1F527}${"x".repeat(200)}`);
    await bank.syncConnection(ACTOR, id);
    const kurz = ohneAntwort(`${davor}\ufffd…`);
    expect(await stand()).toEqual({ a: kurz, b: kurz });
  });

  it("ein stillgelegtes Konto bekommt vom Ausfall nichts mit, auch wenn es wieder aufgenommen wird", async () => {
    const id = await verbinden();
    const a = (await bank.listAccounts()).find((k) => k.name === "a")!.id;
    await bank.closeAccount(ACTOR, { id: a, closedOn: today() });
    stoerung.set("b", 503);
    await bank.syncConnection(ACTOR, id);
    await bank.reopenAccount(ACTOR, a);
    expect(await stand()).toEqual({ a: null, b: gescheitert(503) });
  });

  it("ein Konflikt bleibt „Konflikt“, auch wenn danach die Bank ausfällt", async () => {
    const id = await verbinden();
    umsaetze.set("a", [umsatz("5.00")]);
    await bank.syncConnection(ACTOR, id);
    umsaetze.set("a", [umsatz("6.00")]);
    expect((await bank.syncConnection(ACTOR, id)).error).toContain("Konflikt");
    expect(await stand()).toEqual({ a: "Konflikt", b: null });

    // Erst fällt die Bank nach dem Konto mit dem Konflikt aus, dann schon an ihm: „Klären“ gibt es nur beim Status „Konflikt“
    for (const uid of ["b", "a"]) {
      stoerung.clear();
      stoerung.set(uid, 503);
      await bank.syncConnection(ACTOR, id);
      expect(await stand()).toEqual({ a: "Konflikt", b: gescheitert(503) });
    }
  });

  it("ein geklärter Konflikt hinterlässt am Konto keinen Fehlschlag", async () => {
    const id = await verbinden();
    for (const betrag of ["5.00", "6.00"]) {
      umsaetze.set("a", [umsatz(betrag)]);
      await bank.syncConnection(ACTOR, id);
    }
    const [konflikt] = await bank.openConflicts();
    await bank.resolveConflict(ACTOR, { conflictId: konflikt!.id, decision: "keep" });
    expect(await stand()).toEqual({ a: null, b: null });
  });

  it("eine Ablehnung, die kein Konflikt ist, steht am Konto, etwa wenn die Bank zwei Konten mit derselben Kennung meldet", async () => {
    const id = await verbinden();
    for (const uid of ["a", "b"]) umsaetze.set(uid, [umsatz("5.00")]);
    await bank.syncConnection(ACTOR, id);
    await sql`update bank_connections set accounts = jsonb_set(accounts, '{1,identificationHash}', '"hash-a"')`;
    await bank.syncConnection(ACTOR, id);
    expect(await stand()).toEqual({ a: null, b: "Fehlgeschlagen: Die Quelle des Abrufs ist schon mit einem anderen Konto verbunden." });
  });

  it("lehnt die Bank die Zustimmung ab, heißt es an jedem Konto „Abgelaufen“, auch nach einem Fehler an einem davon", async () => {
    const id = await verbinden();
    stoerung.set("a", 408).set("b", 403);
    await bank.syncConnection(ACTOR, id);
    expect(await stand()).toEqual({ a: "Abgelaufen", b: "Abgelaufen" });
  });

  it("läuft die Zustimmung nach einem Fehlschlag ab, heißt es „Abgelaufen“ mit „Neu anmelden“, schon vor dem nächsten Abruf", async () => {
    const id = await verbinden();
    stoerung.set("a", 503);
    await bank.syncConnection(ACTOR, id);
    const status = async () => (await karten.abrufUndKarten(await bank.listAccounts())).karten.karten.map((k) => `${k.status?.text}: ${loesungFuer(k)?.label}`);
    expect(await status()).toEqual(Array(2).fill("Fehlgeschlagen: Jetzt abrufen"));
    await sql`update bank_connections set valid_until = now() - interval '1 hour'`;
    expect(await status()).toEqual(Array(2).fill("Abgelaufen: Neu anmelden"));
  });
});
