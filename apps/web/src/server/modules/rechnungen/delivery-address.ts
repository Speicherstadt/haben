import type { DeliveryAddress } from "@haben/dokumente";
import { deliveryAddressSchema } from "../stammdaten/index.ts";

/*
 * Abweichende Lieferanschrift am Beleg (#913): an Rechnung und Angebot, `null` = wie die Rechnungsanschrift
 * (die des Kunden). Sie wird mit dem Beleg festgeschrieben und geht in Rechnung aus Angebot, Korrektur, Storno und Kopie
 * über; Auftragsbestätigung und Lieferschein zeigen die ihres Angebots bzw. ihrer Rechnung. Im PDF steht sie im Kopfblock,
 * in der E-Rechnung als BT-70 und BG-15. Die Steuer richtet sich weiter nach dem Kunden, nicht nach dem Lieferort.
 * Gespeicherte Lieferanschriften am Kontakt (stammdaten/lieferanschriften.ts) kommen als Kopie hierher.
 */

/** Feld für die Schemas von Rechnungs- und Angebotsentwurf */
export const deliveryAddressField = { deliveryAddress: deliveryAddressSchema.nullable().default(null) };

/** Spalte aus der Eingabe, geprüft und getrimmt wie in den Schemas; fehlt sie, gilt die Anschrift des Kunden */
export function deliveryAddressColumn(value: DeliveryAddress | null | undefined): DeliveryAddress | null {
  return value ? deliveryAddressSchema.parse(value) : null;
}

/** Für PDF und E-Rechnung; ohne abweichende Lieferanschrift nichts */
export function documentDeliveryAddress(row: { deliveryAddress: DeliveryAddress | null }): { deliveryAddress?: DeliveryAddress } {
  const address = row.deliveryAddress;
  if (!address) return {};
  const { adresszusatz, ...rest } = address;
  return { deliveryAddress: { ...rest, ...(adresszusatz ? { adresszusatz } : {}) } };
}
