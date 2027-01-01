import { z } from "zod";
import { UserError } from "../errors.ts";
import { MAX_DOCUMENT_SIZE } from "../grenzen.ts";
import { type UnterlageEingabe, unterlageSchema } from "../modules/unterlagen/index.ts";

/**
 * Formular „Unterlage hinzufügen“ (UnterlagenCard): Datei, Bezeichnung und Datum, dazu im Feld `feld` der Kontakt bzw. das
 * Darlehen; `fehlt` ist die Meldung, wenn die Angabe keine ID ist.
 */
export function unterlageAusFormular(data: unknown, feld: "contactId" | "loanId", fehlt: string): { id: string; file: File; input: UnterlageEingabe } {
  if (!(data instanceof FormData)) throw new UserError("FormData erwartet");
  const id = z.uuid().safeParse(data.get(feld));
  if (!id.success) throw new UserError(fehlt);
  const file = data.get("file");
  if (!(file instanceof File)) throw new UserError("Keine Datei ausgewählt.");
  if (file.size > MAX_DOCUMENT_SIZE) throw new UserError(`${file.name}: größer als 20 MB.`);
  return { id: id.data, file, input: unterlageSchema.parse({ label: data.get("label"), date: data.get("date") }) };
}
