import { z } from "zod";

export const seitenFelder = {
  /** Kurz, er steht im Menü */
  name: z.string().trim().min(1, "Name fehlt").max(40, "Der Name darf höchstens 40 Zeichen lang sein."),
  url: z.string().trim().min(1, "Adresse fehlt").max(2000, "Die Adresse ist zu lang."),
};

/**
 * Prüft die Adresse einer eigenen Seite (#199), bevor Haben sie im Rahmen zeigt.
 *
 * - Nur http und https: `javascript:` oder `data:` liefen sonst im Rahmen mit.
 * - Keine Zugangsdaten in der Adresse: sie stünden im Menü, im Seitenquelltext und im Änderungsprotokoll.
 * - Nicht die Herkunft von Haben selbst: Eine Seite derselben Herkunft dürfte trotz `sandbox` das Attribut entfernen
 *   (allow-scripts mit allow-same-origin) und hätte die volle Sitzung, könnte also festschreiben und an ELSTER senden.
 * - Nicht der Hostname von Haben, auch nicht mit anderem Port: Cookies gelten je Hostname, nicht je Port (RFC 6265, 8.5);
 *   der Browser schickte der Seite sonst das Sitzungscookie von Haben. Eine Subdomain hat einen eigenen Hostnamen.
 *
 * `vorhanden`: Einträge von früher (Links des Betreibers, Einstellungen einer anderen Instanz) auf demselben Hostnamen
 * brechen weder den Start noch den Import ab. Haben zeigt sie dann gesperrt (`sharesHost`, EigeneSeiteNav.blocked).
 */

/** Ergebnis als Wert: die bereinigte Adresse oder die Meldung für den Nutzer */
type PageUrlResult = { ok: true; url: string } | { ok: false; message: string };

/** „haben.example.de.“ mit Punkt am Ende ist derselbe Host */
const hostOf = (url: string) => new URL(url).hostname.replace(/\.$/, "");

/** Liegt die Seite auf dem Hostnamen von Haben? Port und Protokoll zählen nicht */
export const sharesHost = (url: string, habenUrl: string) => hostOf(url) === hostOf(habenUrl);

export function checkPageUrl(raw: string, habenUrl: string, { vorhanden = false } = {}): PageUrlResult {
  const url = URL.parse(raw.trim());
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
    return { ok: false, message: "Bitte eine vollständige Adresse mit https:// oder http:// angeben." };
  }
  if (url.username || url.password) {
    return { ok: false, message: "Die Adresse darf keinen Benutzernamen und kein Passwort enthalten." };
  }
  if (vorhanden ? url.origin === new URL(habenUrl).origin : sharesHost(url.href, habenUrl)) {
    return {
      ok: false,
      message: "Die Seite muss unter einer anderen Adresse laufen als Haben, etwa einer eigenen Subdomain. Ein anderer Port reicht nicht.",
    };
  }
  return { ok: true, url: url.href };
}
