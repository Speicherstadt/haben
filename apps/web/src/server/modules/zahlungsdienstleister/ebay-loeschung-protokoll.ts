import { createHash, createPublicKey, verify } from "node:crypto";
import { z } from "zod";

const kennung = z.string().min(1).max(1024);
const nachricht = z.object({
  metadata: z.object({ topic: z.literal("MARKETPLACE_ACCOUNT_DELETION"), schemaVersion: z.literal("1.0") }),
  notification: z.object({
    notificationId: z.string().min(1).max(200),
    eventDate: z.iso.datetime({ offset: true }),
    data: z.object({ username: kennung.optional(), userId: kennung, eiasToken: kennung.optional() }),
  }),
});
const signaturSchema = z.object({ kid: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/), signature: z.string().min(1).max(2048) });
export type Loeschmeldung = { id: string; eventAt: Date; kennungen: { username?: string; userId: string; eiasToken?: string } };

/** https://developer.ebay.com/develop/guides/sell/marketplace-user-account-deletion */
export function challengeAntwort(challenge: string, token: string, endpoint: string) {
  return createHash("sha256").update(challenge).update(token).update(endpoint).digest("hex");
}

/**
 * eBays eigenes Node-SDK prüft ECC/SHA1 über JSON.stringify(message), nicht über die Einrückung des HTTP-Bodys.
 * Algorithmus nie aus der unbeglaubigten Kopfzeile übernehmen; keine weiteren Algorithmen versuchen.
 * https://github.com/eBay/event-notification-nodejs-sdk/blob/main/lib/validator.js
 * https://github.com/eBay/event-notification-nodejs-sdk/blob/main/lib/constants.js
 */
export async function pruefeLoeschmeldung(body: string, header: string, schluessel: (kid: string) => Promise<string>): Promise<Loeschmeldung | null> {
  let original: unknown;
  let signatur: z.infer<typeof signaturSchema>;
  let daten: z.infer<typeof nachricht>;
  try {
    if (!header || header.length > 4096) return null;
    original = JSON.parse(body);
    daten = nachricht.parse(original);
    signatur = signaturSchema.parse(JSON.parse(Buffer.from(header, "base64").toString("utf8")));
  } catch {
    return null;
  }
  // Fehler beim Abruf bleiben Fehler: eBay soll erneut zustellen, wenn sein Schlüsseldienst ausfällt.
  const pem = await schluessel(signatur.kid);
  try {
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== "ec") return null;
    if (!verify("sha1", Buffer.from(JSON.stringify(original)), key, Buffer.from(signatur.signature, "base64"))) return null;
  } catch {
    return null;
  }
  return { id: daten.notification.notificationId, eventAt: new Date(daten.notification.eventDate), kennungen: daten.notification.data };
}
