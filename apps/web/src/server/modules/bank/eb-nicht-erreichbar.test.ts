import { generateKeyPairSync } from "node:crypto";
import { EnableBankingClient } from "@haben/import";
import type postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setupTestDb, testDatabaseUrl } from "../../test-db.ts";

const ACTOR = "test-user";
const GRUND = "Enable Banking nicht erreichbar: fetch failed.";
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

/* Der Grund eines Netzwerkfehlers endet anders als der einer Fehlerantwort ohne Punkt: Den setzt jede Stelle, die ihn meldet */
describe.skipIf(!testDatabaseUrl)("Enable Banking nicht erreichbar: jede Meldung endet mit Punkt (Postgres)", () => {
  let bank: typeof import("./index.ts");
  let zugang: typeof import("./eb-zugang.ts");
  let sql: postgres.Sql;
  /** Letzter Teil des Pfads, unter dem keine Antwort kommt */
  let stumm = "";
  let state = "";

  const antworten = (async (url: string, init?: RequestInit) => {
    const teil = new URL(url).pathname.split("/").at(-1)!;
    if (teil === stumm) throw new TypeError("fetch failed");
    if (teil === "aspsps") return Response.json({ aspsps: [{ name: "Testbank", country: "DE", psu_types: ["business"] }] });
    if (teil === "transactions") return Response.json({ transactions: [] });
    if (teil !== "auth") return Response.json({ balances: [] });
    state = (JSON.parse(String(init?.body)) as { state: string }).state;
    return Response.json({ url: "https://bank.example/login" });
  }) as unknown as typeof fetch;

  const starten = () => bank.startConnection(ACTOR, { aspspName: "Testbank", country: "DE", psuType: "business" });

  beforeAll(async () => {
    sql = await setupTestDb();
    Object.assign(process.env, { ENABLE_BANKING_APP_ID: "app-1", ENABLE_BANKING_KEY: "unbenutzt" });
    bank = await import("./index.ts");
    zugang = await import("./eb-zugang.ts");
    bank.setEnableBankingClientFactory((o) => new EnableBankingClient({ ...o, privateKey, fetch: antworten, sleep: async () => {} }));
  }, 60_000);

  beforeEach(() => {
    stumm = "";
  });

  afterAll(async () => {
    await sql?.end();
  });

  // Zuerst: Danach liegt die Bankliste im Zwischenspeicher
  it("Bankliste", async () => {
    stumm = "aspsps";
    await expect(bank.listBanks()).rejects.toMatchObject({ message: `Bankliste nicht abrufbar: ${GRUND}` });
  });

  it("Zugang speichern", async () => {
    stumm = "aspsps";
    await expect(zugang.saveEnableBankingSettings(ACTOR, { applicationId: "app-1", privateKey })).rejects.toMatchObject({
      message: `Der Zugang ist nicht gespeichert: ${GRUND}`,
    });
  });

  it("Verbindung starten", async () => {
    stumm = "auth";
    await expect(starten()).rejects.toMatchObject({ message: `Die Verbindung konnte nicht gestartet werden: ${GRUND}` });
  });

  it("Verbindung abschließen", async () => {
    await starten();
    stumm = "sessions";
    expect((await bank.completeConnection(ACTOR, { state, code: "code-1" })).message).toBe(`Die Verbindung konnte nicht abgeschlossen werden: ${GRUND}`);
  });

  it("Kennung des Kontos", async () => {
    const { encrypt } = await import("../../crypto.ts");
    const iban = "DE12500105170648489890";
    const konto = await bank.createAccount(ACTOR, { name: "Giro", iban, purpose: "geschaeft" });
    const accounts = [{ uid: "giro", iban, name: "Giro", bankAccountId: konto.id, syncedTo: null }];
    const [verbindung] = await sql`insert into bank_connections (aspsp_name, aspsp_country, psu_type, status, ciphertext, accounts, valid_until)
      values ('Testbank', 'DE', 'business', 'aktiv', ${encrypt(Buffer.from("sitzung"))}, ${JSON.stringify(accounts)}::jsonb, '2099-12-31') returning id`;
    stumm = "details";
    expect((await bank.syncConnection(ACTOR, verbindung!.id, "2026-10-21")).error).toBe(
      `Giro: Nichts gespeichert, weil die Kennung des Kontos bei der Bank nicht abrufbar war: ${GRUND}`,
    );
  });
});
