import type { UmsatzStand } from "../rechnungen/index.ts";

/**
 * Für Tests, die festschreiben: `kleinunternehmerStand`, erst beim Aufruf geladen, wie die Testdateien ihre Module erst
 * nach `setupTestDb` laden.
 */
export const kleinunternehmerStand: UmsatzStand = async (heute, foundedOn, tx) =>
  (await import("./kleinunternehmer.ts")).kleinunternehmerStand(heute, foundedOn, tx);
