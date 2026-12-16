import { createPrivateKey, sign } from "node:crypto";

/**
 * eBay GET-Signatur nach RFC 9421. @path enthält keinen Query-String.
 * https://developer.ebay.com/develop/guides/sell/digital-signatures-for-apis
 * eBay liefert den privaten Ed25519-Schlüssel als PKCS#8 in Base64, den öffentlichen als JWE.
 */
export function ebaySignatur(url: URL, privateKey: string, jwe: string, now = new Date()): Record<string, string> {
  const parameter = '("x-ebay-signature-key" "@method" "@path" "@authority");created=' + Math.floor(now.getTime() / 1000);
  const basis = [
    '"x-ebay-signature-key": ' + jwe,
    '"@method": GET',
    '"@path": ' + url.pathname,
    '"@authority": ' + url.host,
    '"@signature-params": ' + parameter,
  ].join("\n");
  const key = createPrivateKey({ key: Buffer.from(privateKey, "base64"), format: "der", type: "pkcs8" });
  return {
    "x-ebay-signature-key": jwe,
    "signature-input": "sig1=" + parameter,
    signature: "sig1=:" + sign(null, Buffer.from(basis), key).toString("base64") + ":",
  };
}
