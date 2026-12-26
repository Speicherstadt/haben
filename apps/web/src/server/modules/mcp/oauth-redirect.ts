/**
 * Adressen, an die Haben einen Autorisierungscode über https schicken darf; weitere Anbieter kommen hier dazu. Claude nutzt für
 * Web, Desktop, Mobil und Cowork genau eine (https://claude.com/docs/connectors/building/authentication, „Callback URLs“);
 * dieselbe unter claude.com nimmt Haben seit jeher an. Den ganzen Pfad zu prüfen, hält andere Seiten dieser Hosts heraus,
 * die einen Code weiterreichen könnten.
 */
const REDIRECT_URIS = new Set(["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"]);
/** Lokale Clients (RFC 8252, 7.3) auf beliebigem Port */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** Nur die Rückleitung von Claude über https oder http auf Loopback, ohne Fragment und ohne Zugangsdaten in der URL */
export function allowedRedirectUri(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.protocol === "https:") return REDIRECT_URIS.has(url.href);
  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
}

/** Loopback-IP-Adressen, bei denen der Port beim Autorisieren frei ist (RFC 8252, 7.3); „localhost“ bleibt exakt (8.3) */
const LOOPBACK_IPS = new Set(["127.0.0.1", "[::1]"]);

/**
 * Passt die Redirect-URI der Anfrage zu einer registrierten? Exakter Vergleich, nur bei Loopback-IP-Adressen darf der Port
 * abweichen: Lokale Clients holen sich erst beim Start einen freien Port.
 */
export function redirectUriMatches(registered: string, requested: string): boolean {
  if (registered === requested) return true;
  let a: URL;
  let b: URL;
  try {
    a = new URL(registered);
    b = new URL(requested);
  } catch {
    return false;
  }
  if (a.protocol !== "http:" || !LOOPBACK_IPS.has(a.hostname) || b.username || b.password || b.hash) return false;
  return b.protocol === a.protocol && b.hostname === a.hostname && b.pathname === a.pathname && b.search === a.search;
}
