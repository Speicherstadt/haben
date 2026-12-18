import { defineHandler } from "nitro/h3";
import { appRunningLockHeld } from "./sso-mode.ts";

/**
 * Globale Middleware von Nitro (vite.config.ts), vor jeder Route, auch vor /api/health. Nitro wartet nicht auf Plugins
 * und nimmt Anfragen an, bevor plugins/setup-code.ts die Sperre der laufenden App hält; in diesem Fenster kämen Befehle,
 * die nur bei gestoppter App laufen dürfen (SSO-Übernahme, Wiederherstellung des lokalen Inhabers), an ihr vorbei
 * (#3433). Jede Anfrage wartet deshalb auf den Erwerb, auch auf das Ende eines Befehls, der die Sperre gerade exklusiv
 * hält. Die Dateien aus public/ und /assets/** liefert Nitro vorher aus; Daten enthalten sie keine.
 */
export default defineHandler(async () => {
  if (await appRunningLockHeld()) return;
  // Der erste Erwerb scheiterte (der Server beendet sich) oder das Herunterfahren kam ihm zuvor
  return new Response("Haben startet oder wird beendet.", { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "5" } });
});
