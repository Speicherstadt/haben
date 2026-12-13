/// <reference lib="webworker" />
import { grosseDateienAuslagern } from "./lib/teil-upload-transfer.ts";

/*
 * Service Worker der App, gebaut als /sw.js (Plugin in vite.config.ts). Er speichert bewusst nichts zwischen:
 * Buchhaltungsdaten bleiben auf dem Server. Gebraucht wird er fürs Installieren als App und für das Teilen-Ziel der
 * installierten App, das große Dateien vor dem Absenden in Teilen hochlädt (#1301).
 */

const worker = self as unknown as ServiceWorkerGlobalScope;
const TEILEN = "/api/belege/teilen";

/** Static Routing API (Service Workers, „addRoutes(rules)“); lib.webworker von TypeScript kennt sie noch nicht */
interface RouterCondition {
  urlPattern?: string;
  requestMethod?: string;
  not?: RouterCondition;
}
type MitRouten = ExtendableEvent & { addRoutes(rules: { condition: RouterCondition; source: "fetch-event" | "network" }[]): Promise<void> };

/*
 * Einen fetch-Handler gibt es nur mit statischen Routen (bisher Chromium), die ihn allein fürs Teilen wecken. Ohne sie
 * weckte ein Handler den Worker vor jeder Anfrage jedes Tabs, und ein Fehler darin träfe alle. Andere Browser haben kein
 * Teilen-Ziel und bleiben ohne Handler: Chrome verlangt ihn fürs Installieren nicht mehr. Geprüft wird beim ersten
 * Ausführen des Skripts, denn nur dort angemeldete Handler zählen, und addRoutes lehnt „fetch-event“ ohne Handler ab
 * (Spezifikation Service Workers, „addRoutes(rules)“ und „Should Skip Event“).
 */
const installEvent = (worker as unknown as { InstallEvent?: { prototype: object } }).InstallEvent;
const statischeRouten = installEvent !== undefined && "addRoutes" in installEvent.prototype;

worker.addEventListener("install", (event) => {
  void worker.skipWaiting();
  if (!statischeRouten) return;
  const teilen: RouterCondition = { urlPattern: TEILEN, requestMethod: "POST" };
  // Es gilt die erste passende Regel („Get Router Source“); eine leere Bedingung lehnt der Browser ab („Verify Router
  // Condition“), daher „alles andere“ über not. Den Pfad löst er gegen die URL von /sw.js auf („Parse URL Pattern“).
  // Lehnt ein älteres Chromium die Regeln ab, scheitert nur addRoutes, nicht die Installation; dann weckt jede Anfrage
  // den Handler, und er reicht alles außer dem Teilen unverändert durch.
  void (event as MitRouten).addRoutes([
    { condition: teilen, source: "fetch-event" },
    { condition: { not: teilen }, source: "network" },
  ]);
});
worker.addEventListener("activate", (event) => event.waitUntil(worker.clients.claim()));
if (statischeRouten) worker.addEventListener("fetch", teilenHochladen);

/** Lädt große Dateien aus dem Teilen-Menü vorab in Teilen hoch und schickt das Formular mit Verweisen ab */
function teilenHochladen(event: FetchEvent) {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "POST" || url.origin !== worker.location.origin || url.pathname !== TEILEN) return;
  // Keine Formulare fremder Seiten übernehmen; der Server prüft die Herkunft ebenfalls
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return;
  if (!site && request.headers.has("origin") && request.headers.get("origin") !== url.origin) return;
  event.respondWith(
    (async () => {
      const form = await request.formData();
      await grosseDateienAuslagern(form);
      const headers = new Headers(request.headers);
      // fetch setzt die Boundary des neuen Formulars selbst
      headers.delete("content-type");
      headers.delete("content-length");
      return fetch(new Request(request, { headers, body: form }));
    })().catch((error: unknown) => {
      if (error instanceof Error && "status" in error && error.status === 401) return Response.redirect(new URL("/login", url), 303);
      return new Response(error instanceof Error ? error.message : "Hochladen fehlgeschlagen.", { status: 400 });
    }),
  );
}
