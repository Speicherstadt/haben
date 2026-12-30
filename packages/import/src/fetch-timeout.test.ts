import { generateKeyPairSync } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it, vi } from "vitest";
import { EnableBankingClient } from "./enablebanking/client.ts";
import { createEtsyClient, exchangeCode } from "./etsy-api.ts";
import { PayPalClient } from "./paypal/client.ts";
import { createAppStoreClient } from "./stores/appstore.ts";
import { createGooglePlayClient } from "./stores/googleplay.ts";
import { StripeClient } from "./stripe/client.ts";
import { stripeDocumentsClient } from "./stripe/documents-client.ts";

/*
 * Jeder Client gegen einen echten lokalen Server: Nur so zeigt sich, was `fetch` tut, wenn eine Antwort ausbleibt, mitten im
 * Text verstummt oder abreißt. `pfad` ist die Anfrage, die hängt; alle anderen beantwortet der Server.
 */

const pem = { type: "pkcs8", format: "pem" } as const;
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export(pem).toString();
const p8 = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export(pem).toString();
const NOW = Date.parse("2026-11-10T12:00:00Z");

/** Was jeder Client gegen den lokalen Server bekommt; ohne `timeoutMs` gilt seine eigene Zeitgrenze */
interface Umgebung {
  baseUrl: string;
  timeoutMs?: number;
}
const laufzeit = ({ timeoutMs }: Umgebung) => ({ now: () => NOW, sleep: async () => {}, ...(timeoutMs ? { timeoutMs, requestTimeoutMs: timeoutMs } : {}) });

const enableBanking = (u: Umgebung) => new EnableBankingClient({ applicationId: "app", privateKey: rsa, baseUrl: u.baseUrl, ...laufzeit(u) });
const etsy = (u: Umgebung, expiresAt = NOW) =>
  createEtsyClient({
    keystring: "abc",
    shopId: "1",
    tokens: { accessToken: "alt", refreshToken: "neu", expiresAt },
    baseUrl: u.baseUrl,
    tokenUrl: `${u.baseUrl}/token`,
    runtime: laufzeit(u),
  });
const googlePlay = (u: Umgebung) =>
  createGooglePlayClient({
    serviceAccount: { clientEmail: "haben@beispiel.example", privateKey: rsa },
    bucket: "pubsite_prod_rev_1",
    tokenUrl: `${u.baseUrl}/token`,
    storageUrl: u.baseUrl,
    ...laufzeit(u),
  });
const appStore = (u: Umgebung) =>
  createAppStoreClient({
    credentials: { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34", vendorNumber: "85012345", privateKey: p8 },
    baseUrl: u.baseUrl,
    ...laufzeit(u),
  });
const paypal = (u: Umgebung) => new PayPalClient({ clientId: "client", clientSecret: "secret", baseUrl: u.baseUrl, ...laufzeit(u) });
const stripe = (u: Umgebung) => new StripeClient({ apiKey: "rk_live_beispiel", baseUrl: u.baseUrl, ...laufzeit(u) });
/** Dateien nimmt der Client nur von Stripe selbst; der Test leitet die Adresse auf den lokalen Server um */
const stripeDatei = (u: Umgebung) => {
  const umgeleitet = ((url: string, init?: RequestInit) => fetch(url.replace("https://pay.stripe.com", u.baseUrl), init)) as typeof fetch;
  return stripeDocumentsClient({ apiKey: "rk_live_beispiel", fetch: umgeleitet, ...laufzeit(u) }).pdf("https://pay.stripe.com/datei");
};

/** Gültige Antworten für alle Clients, nach der Adresse der Anfrage */
const ANTWORTEN: [RegExp, string][] = [
  [/token$/, '{"access_token":"t","expires_in":3600}'],
  [/transactions/, '{"transactions":[],"transaction_details":[],"data":[],"has_more":false}'],
  [/ledger-entries/, '{"count":0,"results":[]}'],
  [/sessions/, '{"session_id":"s"}'],
];
const beantworten = (antwort: ServerResponse, url: string) => void antwort.end(ANTWORTEN.find(([muster]) => muster.test(url))?.[1] ?? "{}");

interface Fall {
  name: string;
  /** Die Anfrage, die hängt */
  pfad: RegExp;
  /** So nennt die Meldung den Anbieter */
  anbieter: string;
  grenze: number;
  rufen: (u: Umgebung) => Promise<unknown>;
}

const EB = { anbieter: "Enable Banking", grenze: 120_000 };
const ETSY = { anbieter: "Etsy", grenze: 30_000 };
const GOOGLE = { anbieter: "Google Cloud Storage", grenze: 120_000 };
const APPLE = { anbieter: "App Store Connect", grenze: 120_000 };
const PAYPAL = { anbieter: "PayPal", grenze: 30_000 };
const STRIPE = { anbieter: "Stripe", grenze: 80_000 };

const paypalUmsaetze = (u: Umgebung) => paypal(u).transactions("2026-10-01", "2026-10-02");
const LESEND: Fall[] = [
  { ...EB, name: "Enable Banking, Umsätze", pfad: /transactions/, rufen: (u) => enableBanking(u).transactions("k", "2026-10-01") },
  { ...ETSY, name: "Etsy, Verlauf", pfad: /ledger-entries/, rufen: (u) => etsy(u).ledger(1, 2) },
  { ...GOOGLE, name: "Google Play, Anmeldung", anbieter: "Google-Anmeldung", pfad: /token$/, rufen: (u) => googlePlay(u).listEarnings() },
  { ...GOOGLE, name: "Google Play, Liste", pfad: /prefix=/, rufen: (u) => googlePlay(u).listEarnings() },
  { ...GOOGLE, name: "Google Play, Bericht", pfad: /alt=media/, rufen: (u) => googlePlay(u).download("earnings/earnings_202610_1.zip") },
  { ...APPLE, name: "App Store, Bericht", pfad: /financeReports/, rufen: (u) => appStore(u).financeDetail("2026-10") },
  { ...PAYPAL, name: "PayPal, Anmeldung", pfad: /token$/, rufen: paypalUmsaetze },
  { ...PAYPAL, name: "PayPal, Umsätze", pfad: /transactions/, rufen: paypalUmsaetze },
  { ...STRIPE, name: "Stripe, Umsätze", pfad: /transactions/, rufen: (u) => stripe(u).balanceTransactions("2026-10-01", "2026-10-02") },
];
const TOKEN_ERNEUERN: Fall = { ...ETSY, name: "Etsy, Token erneuern", pfad: /token$/, rufen: (u) => etsy(u, 0).ledger(1, 2) };
/** Den Code aus der Rückleitung nimmt der Anbieter nur einmal */
const EINMALIG: Fall[] = [
  { ...EB, name: "Enable Banking, Sitzung", pfad: /sessions/, rufen: (u) => enableBanking(u).createSession("code") },
  {
    ...ETSY,
    name: "Etsy, Code eintauschen",
    pfad: /token$/,
    rufen: (u) =>
      exchangeCode({ keystring: "abc", redirectUri: "https://haben.example", code: "c", verifier: "v", tokenUrl: `${u.baseUrl}/token`, runtime: laufzeit(u) }),
  },
];
const ALLE = [...LESEND, TOKEN_ERNEUERN, ...EINMALIG];

type Antworten = (antwort: ServerResponse, url: string, versuch: number) => void;

/** Ruft gegen einen Server auf, der die Anfragen auf `pfad` an `haengt` gibt und alle anderen beantwortet */
async function gegenServer({ pfad, rufen }: Pick<Fall, "pfad" | "rufen">, haengt: Antworten, timeoutMs?: number) {
  const versuche: string[] = [];
  const server = createServer((anfrage, antwort) => {
    const url = anfrage.url!;
    if (!pfad.test(url)) return beantworten(antwort, url);
    versuche.push(url);
    haengt(antwort, url, versuche.length);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ergebnis = await rufen({ baseUrl, timeoutMs }).catch((error: unknown) => error);
  server.closeAllConnections();
  server.close();
  return { ergebnis, versuche: versuche.length };
}

const halb = (antwort: ServerResponse, status = 200) => void antwort.writeHead(status).write('{"a":[');
const abriss = (antwort: ServerResponse) => {
  halb(antwort);
  setTimeout(() => antwort.destroy(), 20);
};

describe("Zeitgrenze der API-Clients", () => {
  it.concurrent.each(ALLE)("$name: gibt auf, wenn keine Antwort kommt, und wiederholt die Anfrage nicht", async (fall) => {
    const { ergebnis, versuche } = await gegenServer(fall, () => {}, 300);
    expect(ergebnis).toMatchObject({ status: 0, message: `${fall.anbieter} antwortet nicht. Versuche es später noch einmal.` });
    // Unter Last kann die Zeit schon ablaufen, bevor die Anfrage ankommt
    expect(versuche).toBeLessThanOrEqual(1);
  });

  it.concurrent.each(ALLE)("$name: gibt auf, wenn die Antwort mittendrin verstummt, und wiederholt die Anfrage nicht", async (fall) => {
    const { ergebnis, versuche } = await gegenServer(fall, (antwort) => halb(antwort), 300);
    expect(ergebnis).toMatchObject({ status: 0, message: `${fall.anbieter} antwortet nicht. Versuche es später noch einmal.` });
    expect(versuche).toBeLessThanOrEqual(1);
  });

  // Länger als sonst: Läuft die Zeit unter Last schon vor dem Kopf der Antwort ab, gibt es keinen Status
  it.concurrent.each([...LESEND, ...EINMALIG])("$name: meldet den Status auch, wenn der Text der Fehlerantwort ausbleibt", async (fall) => {
    const { ergebnis, versuche } = await gegenServer(fall, (antwort) => halb(antwort, 400), 1_500);
    expect(ergebnis).toMatchObject({ status: 400 });
    expect(versuche).toBe(1);
  });

  it.concurrent.each([...LESEND, TOKEN_ERNEUERN])("$name: wiederholt die Anfrage, wenn die Verbindung mitten in der Antwort abreißt", async (fall) => {
    const { ergebnis, versuche } = await gegenServer(fall, (antwort, url, versuch) => (versuch === 1 ? abriss(antwort) : beantworten(antwort, url)), 10_000);
    expect(ergebnis).not.toBeInstanceOf(Error);
    expect(versuche).toBe(2);
  });

  it.concurrent.each(EINMALIG)("$name: schickt den Code nach einem Abriss kein zweites Mal", async (fall) => {
    const { ergebnis, versuche } = await gegenServer(fall, abriss, 10_000);
    expect(ergebnis).toMatchObject({ status: 0, message: expect.stringContaining(`${fall.anbieter} nicht erreichbar: Verbindung abgebrochen`) });
    expect(versuche).toBe(1);
  });

  it.concurrent.each<[string, Antworten, string]>([
    ["keine Antwort kommt", () => {}, "keine Antwort"],
    ["die Datei mittendrin verstummt", (antwort) => halb(antwort), "keine Antwort"],
    ["die Verbindung abreißt", abriss, "Netzwerkfehler"],
  ])("Stripe, Datei: nennt den Grund, wenn %s", async (_, haengt, grund) => {
    const fall = { pfad: /datei/, rufen: stripeDatei };
    const { ergebnis } = await gegenServer(fall, haengt, grund === "Netzwerkfehler" ? 10_000 : 300);
    expect(ergebnis).toMatchObject({ status: 0, message: `Stripe liefert die Datei nicht (${grund}).` });
  });

  it.each([...ALLE, { ...STRIPE, name: "Stripe, Datei", pfad: /datei/, rufen: stripeDatei }])("$name: höchstens $grenze ms je Anfrage", async (fall) => {
    const zeitgrenze = vi.spyOn(AbortSignal, "timeout");
    await gegenServer(fall, beantworten);
    const grenzen = zeitgrenze.mock.calls.map(([ms]) => ms);
    zeitgrenze.mockRestore();
    expect(new Set(grenzen)).toEqual(new Set([fall.grenze]));
  });
});

/** Bun hängt an solche Fehler die abgerufene Adresse (packages/core/src/network.ts) */
describe("Netzwerkfehler ohne die abgerufene Adresse", () => {
  it.concurrent.each(ALLE)("$name: nennt bei einer beschädigten Antwort nur den Grund", async (fall) => {
    const { ergebnis } = await gegenServer(fall, (antwort) => void antwort.writeHead(200, { "content-encoding": "gzip" }).end("kein gzip"));
    expect(ergebnis).toMatchObject({ status: 0, message: `${fall.anbieter} nicht erreichbar: Antwort beschädigt, Proxy prüfen (ZlibError)` });
  });

  it.concurrent.each([
    ["br", "BrotliDecompressionError"],
    ["zstd", "ZstdDecompressionError"],
  ])("erkennt eine beschädigte Antwort auch mit %s", async (encoding, name) => {
    const { ergebnis } = await gegenServer(LESEND[0]!, (antwort) => void antwort.writeHead(200, { "content-encoding": encoding }).end("beschädigt"));
    expect(ergebnis).toMatchObject({ message: `Enable Banking nicht erreichbar: Antwort beschädigt, Proxy prüfen (${name})` });
  });

  it("Enable Banking: nennt bei einer Weiterleitung der zweiten Seite nur den Grund", async () => {
    const seiten = (antwort: ServerResponse, _url: string, versuch: number) =>
      void (versuch === 1 ? antwort.end('{"transactions":[],"continuation_key":"seite-2"}') : antwort.writeHead(302, { location: "/anderswo" }).end());
    const { ergebnis, versuche } = await gegenServer(LESEND[0]!, seiten);
    expect(ergebnis).toMatchObject({ status: 0, message: "Enable Banking nicht erreichbar: Unerwartete Weiterleitung, Proxy prüfen (UnexpectedRedirect)" });
    expect(versuche).toBeGreaterThan(1);
  });
});
