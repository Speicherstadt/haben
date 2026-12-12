import { UserError } from "../../errors.ts";

/** Fehler am Lieferschein, den die Oberfläche als Hinweis zeigt (#2479, #2711) */
export class DeliveryNoteError extends UserError {}

/** Der Lieferschein ist schon festgeschrieben; die REST-API antwortet darauf mit 409 */
export class DeliveryNoteLockedError extends DeliveryNoteError {}
