import type { Millis } from "./invoice.ts";

/*
 * Lieferscheine zum Auftrag (#2479, Entscheidung in #1572): Als geliefert zählt nur, was auf festgeschriebenen
 * Lieferscheinen steht. Mehr zu liefern als offen ist, sperrt nichts (etwa ein Ersatzteil mehr), der Lieferschein nennt
 * dann die Restmenge als Hinweis.
 */

/** Noch offene Menge einer Position; mehr geliefert als bestellt ergibt 0 */
export function deliveryRemainder(ordered: Millis, delivered: Millis): Millis {
  return Math.max(0, ordered - delivered);
}

/** Positionen, die mehr liefern als noch offen ist, mit ihrer Restmenge */
export function overDeliveries(lines: { position: number; ordered: Millis; delivered: Millis; quantity: Millis }[]) {
  return lines
    .map((line) => ({ position: line.position, remainder: deliveryRemainder(line.ordered, line.delivered), quantity: line.quantity }))
    .filter((line) => line.quantity > line.remainder);
}
