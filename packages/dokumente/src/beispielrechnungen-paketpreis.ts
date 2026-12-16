// Beispielrechnungen mit Positionen ohne Einzelpreis (#2084), im XML als Pauschale je Block und Satz; Teil von BEISPIELRECHNUNGEN
import { mixedRateLines, sampleDocument } from "./samples.ts";
import type { InvoiceDocument } from "./types.ts";

/**
 * Paket aus einer Position mit Rabatt zu 19 % und zwei weiteren zu 7 und 19 %, alle ohne Preis; danach Fahrtkosten mit
 * Preis und Zwischensumme, dann ein zweiter Block mit einer Position ohne Preis
 */
function paketpreis(options: Parameters<typeof sampleDocument>[0]): InvoiceDocument {
  const doc = sampleDocument({
    ...options,
    lines: [
      { ...mixedRateLines[0]!, discount: { kind: "prozent", value: 1000 } },
      { ...mixedRateLines[1]! },
      { description: "Teilnehmerunterlagen", quantity: 12000, unit: "Stk.", unitPrice: 1500, taxRate: 1900 },
      { ...mixedRateLines[2]! },
      { description: "Nachbetreuung", quantity: 4000, unit: "Std.", unitPrice: 9500, taxRate: 1900 },
    ],
  });
  const gliederung = [
    { heading: "Workshop-Paket", hidePrice: true },
    { hidePrice: true, detail: "Ausgabe 2026" },
    { hidePrice: true },
    { subtotalAfter: true },
    { heading: "Betreuung", hidePrice: true },
  ];
  return { ...doc, lines: doc.lines.map((line, i) => ({ ...line, ...gliederung[i] })) };
}

/** In allen drei Formaten: netto, brutto mit Gesamtrabatt, als Storno und gegliedert nummeriert */
export const PAKETPREISE: Record<string, InvoiceDocument> = Object.fromEntries(
  (["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const).flatMap((format) => [
    [`paketpreis-${format}`, paketpreis({ format })],
    [`paketpreis-brutto-gesamtrabatt-${format}`, paketpreis({ format, priceMode: "brutto", discount: { kind: "prozent", value: 500 } })],
    [`paketpreis-storno-${format}`, paketpreis({ kind: "storno", format })],
    // Gegliedert nummeriert (#2259): Positionsnummern 1.1, 1.2 als BT-126, die Pauschale mit der Nummer ihrer ersten Position
    [`paketpreis-gegliedert-${format}`, { ...paketpreis({ format }), groupedNumbering: true }],
  ]),
);
