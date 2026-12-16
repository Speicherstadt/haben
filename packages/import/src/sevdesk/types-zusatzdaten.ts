import { z } from "zod";
import { id, ref, str } from "./types.ts";

/* Zod-Schemas für Tags, eigene Kontaktfelder und Verlauf (#2377, #2378); Grundsätze wie in types.ts */

/** GET /Tag: Name eines Tags; an Objekte hängt ihn erst GET /TagRelation */
export const sevTagSchema = z.looseObject({ id, objectName: str, name: str });
export type SevTag = z.infer<typeof sevTagSchema>;

/** GET /TagRelation: ein Tag an einem Objekt (Voucher, Invoice, Order, CreditNote, Contact) */
export const sevTagRelationSchema = z.looseObject({ id, objectName: str, tag: ref, object: ref });
export type SevTagRelation = z.infer<typeof sevTagRelationSchema>;

/** GET /ContactCustomField: Wert eines eigenen Feldes an einem Kontakt; den Namen trägt die Einstellung (OpenAPI, im Testkonto leer) */
export const sevContactCustomFieldSchema = z.looseObject({ id, objectName: str, contact: ref, contactCustomFieldSetting: ref, value: str });
export type SevContactCustomField = z.infer<typeof sevContactCustomFieldSchema>;

/** GET /ContactCustomFieldSetting: Name und Beschreibung eines eigenen Kontaktfeldes */
export const sevContactCustomFieldSettingSchema = z.looseObject({ id, objectName: str, name: str, description: str });
export type SevContactCustomFieldSetting = z.infer<typeof sevContactCustomFieldSettingSchema>;

/**
 * GET /Feed, in der OpenAPI nicht beschrieben: der Reiter „Verlauf“ eines Objekts. `type.id` 1 ist eine Notiz (Text von
 * einer Person, `update` nach dem Bearbeiten später als `create`), alle anderen Typen sind Einträge des Systems mit festem
 * Text, Status oder Betrag; 2 („Kontakt angelegt“) trägt den Text "null" (belegt am Testkonto, Version 1.0).
 */
export const sevFeedSchema = z.looseObject({ id, objectName: str, create: str, update: str, object: ref, text: str, type: ref, user: ref });
export type SevFeed = z.infer<typeof sevFeedSchema>;
