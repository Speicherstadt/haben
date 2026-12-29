import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "./env.ts";

/*
 * Meldung, die eine Rückleitung (Bank) über die Adresse an die Seite gibt. Ohne Siegel zeigt Haben ihren Text nicht: Sonst
 * könnte ein fremder Link dem Inhaber einen beliebigen Text als Meldung von Haben zeigen.
 */

export const meldungSiegeln = (userId: string, meldung: string) =>
  createHmac("sha256", env().BETTER_AUTH_SECRET)
    .update(JSON.stringify(["meldung", userId, meldung]))
    .digest("base64url");

/** Der Text, wenn Haben ihn für dieses Konto geschrieben hat, sonst null */
export function gepruefteMeldung(userId: string, meldung: string, siegel: string): string | null {
  const [erwartet, bekommen] = [meldungSiegeln(userId, meldung), siegel].map((wert) => Buffer.from(wert)) as [Buffer, Buffer];
  return erwartet.length === bekommen.length && timingSafeEqual(erwartet, bekommen) ? meldung : null;
}
