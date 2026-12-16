import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ebaySignatur } from "./signatur.ts";

describe("eBay-Signatur nach RFC 9421", () => {
  it("signiert die vorgeschriebene Basis mit Ed25519, einschließlich Host und Port", () => {
    const { privateKey } = generateKeyPairSync("ed25519");
    const key = privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
    const url = new URL("https://apiz.ebay.com/sell/finances/v1/transaction?limit=1000");
    const headers = ebaySignatur(url, key, "oeffentlicher-jwe", new Date("2026-12-03T00:00:00Z"));
    const parameter = headers["signature-input"]!.slice(5);
    const base = [
      '"x-ebay-signature-key": oeffentlicher-jwe',
      '"@method": GET',
      '"@path": /sell/finances/v1/transaction',
      '"@authority": apiz.ebay.com',
      '"@signature-params": ' + parameter,
    ].join("\n");
    const signature = Buffer.from(headers.signature!.slice(6, -1), "base64");
    expect(verify(null, Buffer.from(base), createPublicKey(privateKey), signature)).toBe(true);
    expect(verify(null, Buffer.from(base.replace("GET", "POST")), createPublicKey(privateKey), signature)).toBe(false);
    expect(headers["signature-input"]).toBe('sig1=("x-ebay-signature-key" "@method" "@path" "@authority");created=1796256000');
  });
});
