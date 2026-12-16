// Beispielrechnungen mit abweichender Lieferanschrift (#913): BT-70 und BG-15; Teil von BEISPIELRECHNUNGEN
import { sampleDocument } from "./samples.ts";
import type { DeliveryAddress, InvoiceDocument } from "./types.ts";

const lieferanschrift: DeliveryAddress = {
  name: "Nordwerk Software GmbH, Lager",
  adresszusatz: "Tor 3",
  strasse: "Lagerweg 7",
  plz: "22113",
  ort: "Hamburg",
  land: "DE",
};

/** Je Format mit Lieferdatum und mit Leistungszeitraum */
export const LIEFERANSCHRIFTEN: Record<string, InvoiceDocument> = Object.fromEntries(
  (["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const).flatMap((format) => [
    [`lieferanschrift-${format}`, { ...sampleDocument({ format }), serviceFrom: "2026-09-30", serviceTo: "2026-09-30", deliveryAddress: lieferanschrift }],
    [
      `lieferanschrift-zeitraum-${format}`,
      { ...sampleDocument({ format }), serviceFrom: "2026-09-01", serviceTo: "2026-09-30", deliveryAddress: lieferanschrift },
    ],
  ]),
);
