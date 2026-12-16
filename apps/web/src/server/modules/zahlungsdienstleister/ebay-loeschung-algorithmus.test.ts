import { generateKeyPairSync, sign, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pruefeLoeschmeldung } from "./ebay-loeschung-protokoll.ts";

describe("eBay-Kontolöschungs-Signaturalgorithmus", () => {
  it("lehnt eine kryptografisch gültige RSA-Signatur trotz behauptetem ECC-Algorithmus ab", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const body = JSON.stringify({
      metadata: { topic: "MARKETPLACE_ACCOUNT_DELETION", schemaVersion: "1.0" },
      notification: {
        notificationId: "rsa-gegenprobe-7",
        eventDate: "2026-12-05T05:30:00Z",
        data: { userId: "synthetische-kennung" },
      },
    });
    const signature = sign("sha1", Buffer.from(body), privateKey);
    expect(verify("sha1", Buffer.from(body), publicKey, signature)).toBe(true);
    const header = Buffer.from(JSON.stringify({ kid: "rsa-key-7", signature: signature.toString("base64"), alg: "ECC", digest: "SHA1" })).toString("base64");
    expect(await pruefeLoeschmeldung(body, header, async () => publicKey.export({ type: "spki", format: "pem" }).toString())).toBeNull();
  });
});
