import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { challengeAntwort, pruefeLoeschmeldung } from "./ebay-loeschung-protokoll.ts";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const key = publicKey.export({ type: "spki", format: "pem" }).toString();
const meldung = {
  metadata: { topic: "MARKETPLACE_ACCOUNT_DELETION", schemaVersion: "1.0" },
  notification: {
    notificationId: "test-meldung",
    eventDate: "2026-12-04T10:00:00Z",
    publishDate: "2026-12-04T10:01:00Z",
    publishAttemptCount: 1,
    data: { username: "muster-kaeufer", userId: "feste-kennung", eiasToken: "legacy-kennung" },
  },
};
const body = JSON.stringify(meldung);
const header = (text = body, kid = "key-1") =>
  Buffer.from(JSON.stringify({ kid, signature: sign("sha1", Buffer.from(text), privateKey).toString("base64"), alg: "SHA1", digest: "SHA1" })).toString(
    "base64",
  );

describe("eBay-Kontolöschungsprotokoll", () => {
  it("bindet die Challenge an Token und die konfigurierte öffentliche URL, nicht den Host-Header", () => {
    const url = "https://meldungen.example/api/ebay/kontoloeschung";
    expect(challengeAntwort("challenge", "token", url)).toBe(
      createHash("sha256")
        .update("challengetoken" + url)
        .digest("hex"),
    );
  });
  it("prüft eBays ECC-Signatur und übernimmt nur die nötigen Kennungen", async () => {
    expect(await pruefeLoeschmeldung(body, header(), async () => key)).toEqual({
      id: "test-meldung",
      eventAt: new Date(meldung.notification.eventDate),
      kennungen: meldung.notification.data,
    });
  });
  it("verifiziert wie das eBay-SDK die JSON-Darstellung auch bei eingerücktem Transport-JSON", async () => {
    expect((await pruefeLoeschmeldung(JSON.stringify(meldung, null, 2), header(), async () => key))?.id).toBe("test-meldung");
  });
  it("lehnt manipulierte Inhalte und fremde Schlüssel ab", async () => {
    expect(await pruefeLoeschmeldung(body.replace("muster-kaeufer", "anderer-kaeufer"), header(), async () => key)).toBeNull();
    const fremd = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).publicKey.export({ type: "spki", format: "pem" }).toString();
    expect(await pruefeLoeschmeldung(body, header(), async () => fremd)).toBeNull();
  });
  it("ruft bei fehlender Signatur, fremdem Thema und ungültiger Schlüsselkennung keinen Anbieter auf", async () => {
    const verboten = async () => {
      throw new Error("Kein Netzaufruf erwartet");
    };
    expect(await pruefeLoeschmeldung(body, "", verboten)).toBeNull();
    expect(await pruefeLoeschmeldung(body, header(body, "https://fremd.example/key"), verboten)).toBeNull();
    expect(await pruefeLoeschmeldung(body.replace("MARKETPLACE_ACCOUNT_DELETION", "ANDERES_THEMA"), header(), verboten)).toBeNull();
  });
  it("nimmt auch eine öffentliche Kennung statt eines Benutzernamens an, ergänzt aber keine Adresse", async () => {
    const ohneName = structuredClone(meldung);
    delete (ohneName.notification.data as { username?: string }).username;
    const text = JSON.stringify(ohneName);
    const result = await pruefeLoeschmeldung(text, header(text), async () => key);
    expect(result?.kennungen).toEqual({ userId: "feste-kennung", eiasToken: "legacy-kennung" });
    expect(result?.kennungen).not.toHaveProperty("address");
  });
});
