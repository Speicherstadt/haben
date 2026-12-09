import { definePlugin } from "nitro";
import { ROBOTS_TAG } from "../security-headers.ts";

// Nitro liefert /assets/**, die Dateien aus public/ und die eigenen Fehlerseiten vor der Middleware in start.ts aus; der
// Hook läuft für jede Antwort (#2559). Antworten der App tragen den Header schon, ihre Köpfe können unveränderlich sein.
export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook("response", (response) => {
    if (response.headers.get("x-robots-tag") !== ROBOTS_TAG) response.headers.set("X-Robots-Tag", ROBOTS_TAG);
  });
});
