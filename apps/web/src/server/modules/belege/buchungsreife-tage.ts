import { jahrFehler } from "../../../lib/jahre.ts";
import type { BookingIssue } from "./buchungsreife.ts";
import type { Document } from "./documents.ts";

/**
 * Belegdatum und Leistungszeitraum außerhalb der Zeiträume, für die Haben Voranmeldungen und Erklärungen kennt: meist ein
 * vertipptes Jahr. Gebucht ließe es sich nicht mehr ändern und stünde in keiner Voranmeldung; speichern lässt es sich.
 */
export function tageAusserhalb(doc: Pick<Document, "documentDate" | "serviceFrom" | "serviceTo">): BookingIssue[] {
  const tage = { documentDate: "Belegdatum", serviceFrom: "Leistungsbeginn", serviceTo: "Leistungsende" };
  return (["documentDate", "serviceFrom", "serviceTo"] as const).flatMap((feld) => {
    const fehler = doc[feld] && jahrFehler(doc[feld]);
    return fehler ? [{ text: `${tage[feld]} ${fehler}`, feld }] : [];
  });
}
