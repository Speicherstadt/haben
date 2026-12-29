import { z } from "zod";
import { ebaySchluesselIpLimit } from "./ebay-loeschung-limit.ts";

type Zugang = { clientId: string; clientSecret: string; sandbox: boolean };

/** So lange vor seinem Ablauf holt Haben einen neuen Token */
const RESERVE_SEKUNDEN = 60;

/** Nur feste eBay-Adressen; weder kid noch eingehende Header dürfen ein Abrufziel bestimmen. */
export function loeschSchluesselClient(
  ladeZugang: () => Promise<Zugang>,
  request: typeof fetch = fetch,
  testAdressen: { apiUrl?: string; tokenUrl?: string } = {},
) {
  const cache = new Map<string, { key: string; bis: number }>();
  const laufend = new Map<string, Promise<string>>();
  const fehler = new Map<string, number>();
  const ipLimit = ebaySchluesselIpLimit();
  let fenster = 0;
  let abfragen = 0;

  // let: Anwendungstoken von eBay, bis er abläuft oder der Zugang sich ändert; ihn je Schlüssel neu zu holen, verbrauchte das Tageslimit
  let token: { fuer: string; wert: string; bis: number } | null = null;

  async function anwendungstoken({ clientId, clientSecret }: Zugang, host: string): Promise<string> {
    const fuer = JSON.stringify([host, clientId, clientSecret]);
    if (token?.fuer === fuer && token.bis > Date.now()) return token.wert;
    const response = await request(testAdressen.tokenUrl ?? host + "/identity/v1/oauth2/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: {
        authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }),
    });
    if (!response.ok) throw new Error("eBay-Anwendungszugang nicht erreichbar.");
    // expires_in in Sekunden (RFC 6749, 5.1), bei eBay 7200; fehlt es, gilt der Token nur für diesen Abruf
    const antwort = z.object({ access_token: z.string().min(1), expires_in: z.number().positive().default(0) }).parse(await response.json());
    token = { fuer, wert: antwort.access_token, bis: Date.now() + (antwort.expires_in - RESERVE_SEKUNDEN) * 1000 };
    return antwort.access_token;
  }

  /** Vor dem Abruf, nicht darin: Die Grenze sagt nichts über den Schlüssel, er bleibt danach nicht wie nach einem Fehler gesperrt */
  function gemeinsameGrenze() {
    // Auch viele zufällige, korrekt geformte kid-Werte dürfen die Anbieter-API nicht unbegrenzt aufrufen.
    if (Date.now() - fenster >= 60_000) {
      fenster = Date.now();
      abfragen = 0;
    }
    if (++abfragen > 10) throw new Error("eBay-Schlüsselabruf vorübergehend begrenzt.");
  }

  async function laden(kid: string) {
    const zugang = await ladeZugang();
    const host = zugang.sandbox ? "https://api.sandbox.ebay.com" : "https://api.ebay.com";
    const access = await anwendungstoken(zugang, host);
    const response = await request((testAdressen.apiUrl ?? host) + "/commerce/notification/v1/public_key/" + encodeURIComponent(kid), {
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: "Bearer " + access },
    });
    // Vor dem Ablauf ungültig geworden, etwa nach einem neuen Client Secret: Der nächste Abruf holt einen neuen
    if (response.status === 401) token = null;
    if (!response.ok) throw new Error("eBay-Signaturschlüssel nicht erreichbar.");
    const { key } = z.object({ key: z.string().min(1).max(10_000) }).parse(await response.json());
    const pem = key.replace("-----BEGIN PUBLIC KEY-----", "-----BEGIN PUBLIC KEY-----\n").replace("-----END PUBLIC KEY-----", "\n-----END PUBLIC KEY-----");
    if (cache.size >= 100) cache.delete(cache.keys().next().value!);
    cache.set(kid, { key: pem, bis: Date.now() + 3600_000 });
    return pem;
  }

  return async (kid: string, ip = "unbekannt"): Promise<string> => {
    if (!/^[A-Za-z0-9_-]{1,200}$/.test(kid)) throw new Error("Ungültige eBay-Schlüsselkennung.");
    const alt = cache.get(kid);
    if (alt && alt.bis > Date.now()) return alt.key;
    if ((fehler.get(kid) ?? 0) > Date.now()) throw new Error("eBay-Schlüsselabruf vorübergehend nicht möglich.");
    if (laufend.has(kid)) return laufend.get(kid)!;
    ipLimit(ip);
    gemeinsameGrenze();
    const result = laden(kid)
      .catch((error: unknown) => {
        if (fehler.size >= 100) fehler.delete(fehler.keys().next().value!);
        fehler.set(kid, Date.now() + 60_000);
        throw error;
      })
      .finally(() => laufend.delete(kid));
    laufend.set(kid, result);
    return result;
  };
}
