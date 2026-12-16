// Beispielrechnungen mit Positionen zu 0,00 € (#2430); Teil von BEISPIELRECHNUNGEN
import { mixedRateLines, sampleDocument } from "./samples.ts";
import type { InvoiceDocument } from "./types.ts";

/**
 * Eine Position mit Preis zu 19 %, dazu eine kostenlose Lieferung zum selben Satz und eine kostenlose Einweisung zu 7 %:
 * Die Aufschlüsselung zu 7 % hat 0,00 € Bemessungsgrundlage (BR-S-08). EN 16931 erlaubt den Betrag 0 an der Position: BR-27
 * verlangt nur einen Einzelpreis (BT-146), der nicht negativ ist, für den Betrag (BT-131) gibt es keine Vorzeichenregel
 */
const nullPositionen = [
  mixedRateLines[0]!,
  { description: "Lieferung frei Haus", quantity: 2000, unit: "Stk." as const, unitPrice: 0, taxRate: 1900 as const },
  { description: "Einweisung vor Ort", quantity: 1000, unit: "Psch." as const, unitPrice: 0, taxRate: 700 as const },
];

/** In allen drei Formaten: netto, brutto mit Gesamtrabatt (verteilt auf die Positionen) und als Storno */
export const NULLPOSITIONEN: Record<string, InvoiceDocument> = Object.fromEntries(
  (["zugferd", "xrechnung-cii", "xrechnung-ubl"] as const).flatMap((format) => [
    [`nullposition-${format}`, sampleDocument({ format, lines: nullPositionen })],
    [
      `nullposition-brutto-gesamtrabatt-${format}`,
      sampleDocument({ format, lines: nullPositionen, priceMode: "brutto", discount: { kind: "prozent", value: 500 } }),
    ],
    [`nullposition-storno-${format}`, sampleDocument({ kind: "storno", format, lines: nullPositionen })],
  ]),
);
