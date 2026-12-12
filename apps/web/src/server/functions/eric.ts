import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { checkFormats } from "@haben/elster";
import { loadCompany } from "../modules/stammdaten/index.ts";
import {
  auftragStand,
  confirmElsterDatenschutz,
  elsterClient,
  elsterMode,
  ericStatus,
  PRODUKT_VERSION,
  PRUEFEN,
  starteAuftrag,
  startEricInstall,
  zugang,
} from "../modules/elster/index.ts";
import { env } from "../env.ts";
import { authMiddleware } from "../middleware.ts";

export const getEricStatus = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(() => ericStatus());

/** Bestätigt die Datenschutzhinweise der Finanzverwaltung (ERiC-Lizenz § 5) */
export const confirmElsterPrivacy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await confirmElsterDatenschutz(context.user.id);
    return { ok: true };
  });

export const installEricLibrary = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ version: z.string().trim().max(20), acceptLicense: z.literal(true, "Zustimmung zu den Nutzungsbedingungen von ERiC fehlt.") }))
  .handler(async ({ data, context }) => {
    startEricInstall(data.version);
    console.log(`ERiC-Download ${data.version} gestartet von ${context.user.id}`);
    return { ok: true };
  });

/**
 * Lässt ERiC die Nachrichten des Postfachs lokal prüfen, ohne zu senden.
 */
export const checkElsterFormats = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(({ context }) => {
    // Mit ERiC ohne eigene Hersteller-ID lehnt das Gateway schon die lokale Prüfung ab
    const client = elsterClient();
    const { herstellerId } = zugang(client, "validate", env().ELSTER_HERSTELLER_ID, PRUEFEN);
    return starteAuftrag({
      schluessel: "formatprobe",
      vorgang: "validate",
      actor: context.user.id,
      arbeit: async () => {
        const company = await loadCompany();
        const a = company.taxpayer.a;
        const results = await checkFormats(client, {
          datenlieferant: (a ? `${a.vorname} ${a.name}`.trim() : company.name) || "Haben",
          herstellerId,
          produktVersion: PRODUKT_VERSION,
        });
        return { mode: elsterMode(), results };
      },
    });
  });

/** Stand einer Übermittlung im Hintergrund (#1300); die Oberfläche fragt ihn ab, bis sie fertig ist */
export const getElsterAuftrag = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(({ data }) => auftragStand(data.id));
