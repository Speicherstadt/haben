import { definePlugin } from "nitro";
import { schliesseBelegseiten } from "../modules/belege/index.ts";

// Wie die Verbindungen zu PostgreSQL (datenbank.ts) hielten die Aufträge der Belegvorschau (#2155) den Server nach
// SIGTERM am Leben, bis podman stop nach 10 s SIGKILL schickt: Jede Seite, die noch gelesen wird oder wartet, darf
// bis zur Zeitgrenze des Lesers laufen.
export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook("close", () => schliesseBelegseiten());
});
