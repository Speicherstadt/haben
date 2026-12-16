import { z } from "zod";
import { ebaySignatur } from "./signatur.ts";
import { ebayAuszahlungen, ebayTransaktionen } from "./finanzdaten.ts";
import type { EbayZugang } from "./schema.ts";
export { ebayTransaktionSchema, ebayZugangSchema } from "./schema.ts";
export type { EbayTransaktion, EbayZugang } from "./schema.ts";

export interface EbayOptionen {
  sandbox: boolean;
  apiUrl?: string;
  tokenUrl?: string;
  fetch?: typeof globalThis.fetch;
}

/** Rohantworten können Personendaten oder Token enthalten und erscheinen deshalb nie in Fehlermeldungen. */
async function antwort(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`eBay beantwortet die Anfrage mit HTTP ${response.status}. Bitte Verbindung und Berechtigungen prüfen.`);
  return response.status === 204 ? null : response.json();
}

export function ebayClient(optionen: EbayOptionen) {
  const request = optionen.fetch ?? globalThis.fetch;
  const api = optionen.apiUrl ?? (optionen.sandbox ? "https://apiz.sandbox.ebay.com" : "https://apiz.ebay.com");
  const tokenUrl =
    optionen.tokenUrl ?? (optionen.sandbox ? "https://api.sandbox.ebay.com/identity/v1/oauth2/token" : "https://api.ebay.com/identity/v1/oauth2/token");

  async function token(app: { clientId: string; clientSecret: string }, daten: Record<string, string>) {
    return antwort(
      await request(tokenUrl, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
        headers: {
          authorization: "Basic " + Buffer.from(app.clientId + ":" + app.clientSecret).toString("base64"),
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(daten),
      }),
    );
  }

  async function get(path: string, accessToken: string, signing?: EbayZugang["signing"]) {
    const url = new URL(path, api);
    return antwort(
      await request(url, {
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
        headers: { authorization: "Bearer " + accessToken, ...(signing ? ebaySignatur(url, signing.privateKey, signing.jwe) : {}) },
      }),
    );
  }

  return {
    async exchange(app: { clientId: string; clientSecret: string; ruName: string }, code: string, now: Date): Promise<EbayZugang> {
      const result = z
        .object({ access_token: z.string(), refresh_token: z.string(), expires_in: z.number().positive(), refresh_token_expires_in: z.number().positive() })
        .parse(await token(app, { grant_type: "authorization_code", code, redirect_uri: app.ruName }));
      return {
        ...app,
        art: "oauth",
        accessToken: result.access_token,
        refreshToken: result.refresh_token,
        expiresAt: now.getTime() + result.expires_in * 1000,
        gueltigBis: now.getTime() + result.refresh_token_expires_in * 1000,
      };
    },
    async erneuern(zugang: EbayZugang, now: Date): Promise<EbayZugang> {
      let aktuell = zugang;
      if (zugang.gueltigBis <= now.getTime()) throw new Error("Die eBay-Freigabe ist abgelaufen. Bitte erneut mit eBay verbinden.");
      if (zugang.expiresAt <= now.getTime() + 60_000) {
        const result = z
          .object({ access_token: z.string(), expires_in: z.number().positive() })
          .parse(await token(zugang, { grant_type: "refresh_token", refresh_token: zugang.refreshToken }));
        aktuell = { ...zugang, accessToken: result.access_token, expiresAt: now.getTime() + result.expires_in * 1000 };
      }
      if (!aktuell.signing || aktuell.signing.expiresAt <= now.getTime() + 30 * 86_400_000) {
        const appToken = z
          .object({ access_token: z.string() })
          .parse(await token(aktuell, { grant_type: "client_credentials", scope: "https://api.ebay.com/oauth/api_scope" }));
        const result = z.object({ privateKey: z.string(), jwe: z.string(), expirationTime: z.number().positive() }).parse(
          await antwort(
            await request(new URL("/developer/key_management/v1/signing_key", api), {
              method: "POST",
              redirect: "error",
              signal: AbortSignal.timeout(30_000),
              headers: { authorization: "Bearer " + appToken.access_token, "content-type": "application/json" },
              body: JSON.stringify({ signingKeyCipher: "ED25519" }),
            }),
          ),
        );
        aktuell = { ...aktuell, signing: { privateKey: result.privateKey, jwe: result.jwe, expiresAt: result.expirationTime * 1000 } };
      }
      return aktuell;
    },
    async accountId(zugang: EbayZugang): Promise<string> {
      const result = z.object({ userId: z.string().min(1) }).parse(await get("/commerce/identity/v1/user/", zugang.accessToken));
      return result.userId;
    },
    transaktionen: (zugang: EbayZugang, von: string, bis: string) => ebayTransaktionen(get, zugang, von, bis),
    auszahlungen: (zugang: EbayZugang, von: string, bis: string) => ebayAuszahlungen(get, zugang, von, bis),
  };
}
export type EbayClient = ReturnType<typeof ebayClient>;
