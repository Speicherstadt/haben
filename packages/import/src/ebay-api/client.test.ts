import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ebayClient, type EbayZugang } from "./client.ts";
const verkauf = {
  transactionId: "123",
  transactionType: "SALE",
  transactionDate: "2026-12-03T12:00:00Z",
  transactionStatus: "PAYOUT",
  bookingEntry: "CREDIT",
  amount: { value: "39.93", currency: "EUR" },
  totalFeeAmount: { value: "10.06", currency: "EUR" },
  orderId: "12-34567-89012",
};

const now = new Date("2026-12-03T12:00:00Z");
const key = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
const zugang: EbayZugang = {
  art: "oauth",
  clientId: "id",
  clientSecret: "secret",
  ruName: "runame",
  accessToken: "token",
  refreshToken: "refresh",
  expiresAt: now.getTime() + 7200_000,
  gueltigBis: now.getTime() + 365 * 86400_000,
  signing: { privateKey: key, jwe: "jwe", expiresAt: now.getTime() + 365 * 86400_000 },
};
describe("eBay-API-Client", () => {
  it("holt alle Seiten mit Signatur und folgt keinem fremden next-Link", async () => {
    const request = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      expect(init?.headers).toHaveProperty("signature");
      return Response.json({ total: 2, next: "https://fremd.invalid/token", transactions: [{ ...verkauf, transactionId: String(request.mock.calls.length) }] });
    });
    const result = await ebayClient({ sandbox: true, fetch: request as typeof fetch }).transaktionen(zugang, "2026-12-03", "2026-12-03");
    expect(result).toHaveLength(2);
    expect(request.mock.calls.map(([url]) => new URL(String(url)).host)).toEqual(["apiz.sandbox.ebay.com", "apiz.sandbox.ebay.com"]);
    expect(new URL(String(request.mock.calls[1]![0])).searchParams.get("offset")).toBe("1");
  });
  it("behandelt 204 als leeren Abruf", async () => {
    const client = ebayClient({ sandbox: false, fetch: vi.fn(async () => new Response(null, { status: 204 })) as typeof fetch });
    expect(await client.transaktionen(zugang, "2026-12-03", "2026-12-03")).toEqual([]);
    expect(await client.auszahlungen(zugang, "2026-12-03", "2026-12-03")).toEqual([]);
  });
  it("erneuert den Access-Token und einen bald ablaufenden Signaturschlüssel", async () => {
    const request = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      if (String(_url).endsWith("/signing_key"))
        return Response.json({ privateKey: key, jwe: "neu", expirationTime: Math.floor(now.getTime() / 1000) + 3600_000 });
      const body = new URLSearchParams(String(init?.body));
      return Response.json({ access_token: body.get("grant_type") === "refresh_token" ? "neu-token" : "app", expires_in: 7200 });
    });
    const next = await ebayClient({ sandbox: false, fetch: request as typeof fetch }).erneuern({ ...zugang, expiresAt: 0, signing: undefined }, now);
    expect(next.accessToken).toBe("neu-token");
    expect(next.signing?.jwe).toBe("neu");
    expect(next.refreshToken).toBe("refresh");
    expect(next.gueltigBis).toBe(zugang.gueltigBis);
    expect(request).toHaveBeenCalledTimes(3);
  });
  it("zeigt API-Rohdaten einschließlich Zugangsdaten nie im Fehler an", async () => {
    const client = ebayClient({
      sandbox: false,
      fetch: vi.fn(async () => Response.json({ message: "secret token private" }, { status: 401 })) as typeof fetch,
    });
    await expect(client.accountId(zugang)).rejects.toThrow("HTTP 401");
    await expect(client.accountId(zugang)).rejects.not.toThrow("secret");
  });
});
