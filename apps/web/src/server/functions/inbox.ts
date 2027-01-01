import { datumsfrage } from "../../lib/datumspruefung.ts";
import { datumsstand } from "../modules/buchhaltung/index.ts";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { kleinunternehmerStand } from "../modules/auswertungen/index.ts";
import {
  ausgangsDateien,
  deleteInboxSettings,
  discardOutgoing,
  dismissSkippedMails,
  documentTypeOf,
  eindeutigePruefen,
  eindeutigeUebernehmen,
  fetchInbox,
  hochladenAusgang,
  inboxLog,
  inboxSettingsSchema,
  inboxSummary,
  listOutgoing,
  outgoingFile,
  saveInboxSettings,
} from "../modules/belege/index.ts";
import { authMiddleware } from "../middleware.ts";

export const getInbox = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ skipped: z.boolean().optional() }))
  .handler(({ data }) => inboxSummary(data));

/** So viele Mails lädt „Mehr anzeigen“ nach */
const LOG_PAGE = 50;

/** Weitere Einträge des Abrufprotokolls */
export const getInboxLog = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ skipped: z.boolean().optional(), before: z.uuid().optional() }))
  .handler(({ data }) => inboxLog({ ...data, limit: LOG_PAGE }));

/** Hinweise auf übersprungene Anhänge auf der Belegseite abhaken */
export const dismissSkippedAttachments = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ ids: z.array(z.uuid()).min(1).max(500) }))
  .handler(async ({ data, context }) => {
    await dismissSkippedMails(context.user.id, data.ids);
    return { ok: true };
  });

export const saveInbox = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(inboxSettingsSchema)
  .handler(async ({ data, context }) => {
    await saveInboxSettings(context.user.id, data);
    return { ok: true };
  });

export const removeInbox = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    await deleteInboxSettings(context.user.id);
    return { ok: true };
  });

/** Jetzt abrufen; die KI-Auslesung läuft im Hintergrund weiter */
export const fetchInboxNow = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => fetchInbox(context.user.id, (work) => void work.catch(() => {})));

/** Mehrere PDFs auf einmal unter „Zu übernehmen“ legen (#4170); gebucht wird nichts */
export const uploadInboxOutgoing = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(ausgangsDateien)
  .handler(({ data, context }) => hochladenAusgang(context.user.id, data));

/** Ausgangsrechnungen aus dem Postfach, der REST-API oder einem Upload, die auf „Übernehmen“ warten; bei der API ist sender der Name des Tokens */
export const getInboxOutgoing = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const rows = await listOutgoing();
    return rows.map((r) => ({
      id: r.id,
      filename: r.filename,
      documentType: documentTypeOf(r),
      herkunft: r.herkunft,
      sender: r.sender,
      subject: r.subject,
      receivedAt: r.receivedAt,
      size: r.size,
    }));
  });

/** Das PDF einer wartenden Ausgangsrechnung, base64, für das Formular zum Übernehmen */
export const readInboxOutgoing = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data }) => {
    const { row, bytes } = await outgoingFile(data.id);
    return { filename: row.filename, mimeType: row.mimeType, base64: Buffer.from(bytes).toString("base64") };
  });

export const discardInboxOutgoing = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => {
    await discardOutgoing(context.user.id, data.id);
    return { ok: true };
  });

/** Höchstens so viele Einträge je Aufruf; jeder liest sein PDF und bucht in einer eigenen Transaktion */
const EINDEUTIGE = z.object({ ids: z.array(z.uuid()).min(1).max(200) });

/** „Alle eindeutigen übernehmen“ (#2628), erster Schritt: welche Einträge ohne Formular gingen, für die Rückfrage; bucht nichts */
export const checkInboxOutgoingUnambiguous = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(EINDEUTIGE)
  .handler(async ({ data }) => {
    const [eintraege, stand] = await Promise.all([eindeutigePruefen(data.ids), datumsstand()]);
    return eintraege.map((e) => (e.eindeutig ? { ...e, datumsfrage: datumsfrage(e.datum, stand) } : e));
  });

/** Nach der Bestätigung: übernimmt die Einträge, die noch eindeutig sind, und nennt für die übrigen den Grund */
export const adoptInboxOutgoingUnambiguous = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(EINDEUTIGE)
  .handler(({ data, context }) => eindeutigeUebernehmen(context.user.id, data.ids, kleinunternehmerStand));
