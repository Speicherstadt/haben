import { createServerOnlyFn, type createCsrfMiddleware } from "@tanstack/react-start";
import { env } from "./env.ts";
import { ohneEndSchraegstriche } from "./pfad.ts";

type CsrfOptions = NonNullable<Parameters<typeof createCsrfMiddleware>[0]>;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** Prüfen selbst: MCP per Bearer-Token ohne Browser, OAuth-Registrierung und Token ohne Sitzungscookie, das Teilen-Ziel lässt auch das Teilen-Menü des Systems zu */
const OWN_CHECK = new Set(["/api/mcp", "/api/belege/teilen", "/api/oauth/register", "/api/oauth/token"]);
/** Lesen und trotzdem prüfen (#4059): Die Antwort hängt an einer freien Suche, eine fremde Seite soll sie nicht auslösen */
const LESEN_GEPRUEFT = new Set(["/api/rechnungen-zip", "/api/belege-zip"]);
/** GET, das trotzdem schreibt: Der DATEV-Export vergibt Personenkonten und schreibt sie fest (das Jahr steht im Pfad) */
const SCHREIBT_BEIM_LESEN = "/api/datev/";

/** Wie der Router: Schrägstrich am Ende und Großschreibung führen auf dieselbe Route */
function lesenGeprueft(pathname: string): boolean {
  const pfad = ohneEndSchraegstriche(pathname).toLowerCase();
  return LESEN_GEPRUEFT.has(pfad) || pfad.startsWith(SCHREIBT_BEIM_LESEN);
}

/** REST-API: meldet sich nur mit Bearer-Token an, nie mit dem Sitzungscookie; eine fremde Seite erbt also keine Rechte */
const API_PREFIX = "/api/v1/";

/**
 * Schreibende Anfragen und die aus `lesenGeprueft` nur von der eigenen Seite: Sec-Fetch-Site, sonst Origin oder Referer müssen
 * passen. Ergänzt SameSite=Lax des Sitzungscookies, auch für Instanzen auf Nachbar-Subdomains.
 * Ohne alle drei Header (kein Browser) entscheidet allein die Anmeldung.
 */
export const csrfOptions: CsrfOptions = {
  filter: ({ request, pathname }) =>
    lesenGeprueft(pathname) ||
    (!SAFE_METHODS.has(request.method) && !OWN_CHECK.has(pathname) && !pathname.startsWith(API_PREFIX) && !pathname.startsWith("/api/eingang/")),
  // „none“ heißt eingetippte Adresse oder Lesezeichen: Keine fremde Seite hat dann ein Fenster, um die Antwort zu beobachten
  secFetchSite: (seite, { request }) => seite === "same-origin" || (seite === "none" && SAFE_METHODS.has(request.method)),
  // Nur im Server: start.ts läuft auch im Browser, und env.ts zöge dort die Konfiguration und node:fs mit (start.test.ts)
  origin: createServerOnlyFn((origin: string) => origin === new URL(env().BETTER_AUTH_URL).origin),
  allowRequestsWithoutOriginCheck: true,
  failureResponse: () => new Response("Anfrage von fremder Seite abgelehnt", { status: 403 }),
};
