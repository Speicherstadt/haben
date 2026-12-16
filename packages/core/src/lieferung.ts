import type { Millis } from "./invoice.ts";
import type { Leistungsangabe } from "./leistungsdatum.ts";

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

/**
 * Liegt das Lieferdatum in einem anderen Kalendermonat als die Leistung, die die Rechnung nennt? Die Rechnung muss den
 * Zeitpunkt der Lieferung nennen (§ 14 Abs. 4 Satz 1 Nr. 6 UStG), der Kalendermonat genügt (§ 31 Abs. 4 UStDV); ein anderer
 * Tag im selben Monat ist deshalb keine Abweichung. Ohne Leistungsangabe nennt die Rechnung ihr Datum.
 */
export function deliveryOutsideServiceMonths(deliveryDate: string, { belegdatum, leistungVon, leistungBis }: Leistungsangabe): boolean {
  const month = (date: string) => date.slice(0, 7);
  return month(deliveryDate) < month(leistungVon ?? leistungBis ?? belegdatum) || month(deliveryDate) > month(leistungBis ?? leistungVon ?? belegdatum);
}

/**
 * Gelieferte Menge einer Position; `recordedAt` = wann der Lieferschein, bei einer Korrektur der erste mit dieser Position,
 * festgeschrieben wurde (ms), `earlierDates` = die Lieferdaten vor den Korrekturen
 */
export type Delivery = { date: string; position: number; quantity: Millis; recordedAt: number; earlierDates?: string[] };

/**
 * Menge einer Position auf einer bestehenden Rechnung, mit dem Zeitraum, den sie als Leistung nennt, sonst ihrem Datum;
 * `createdAt` = wann sie, bei einer Ersatzrechnung die erste, angelegt wurde (ms)
 */
export type InvoicedQuantity = { position: number; quantity: Millis; from: string; to: string; createdAt: number };

/** Nimmt die Menge von vorn aus den passenden Lieferungen: was übrig bleibt, die berührten Tage und die Menge ohne Lieferung */
function take(deliveries: Delivery[], quantity: Millis, fits: (delivery: Delivery) => boolean) {
  const rest: Delivery[] = [];
  const dates: string[] = [];
  const open = deliveries.reduce((left, delivery) => {
    const used = left > 0 && fits(delivery) ? Math.min(delivery.quantity, left) : 0;
    if (used > 0) dates.push(delivery.date);
    if (used < delivery.quantity) rest.push(used > 0 ? { ...delivery, quantity: delivery.quantity - used } : delivery);
    return left - used;
  }, quantity);
  return { rest, dates, open };
}

type Match = (invoice: InvoicedQuantity, delivery: Delivery) => boolean;

const inPeriod = ({ from, to }: InvoicedQuantity, date: string) => from <= date && date <= to;
const inMonths = ({ from, to }: InvoicedQuantity, date: string) => from.slice(0, 7) <= date.slice(0, 7) && date.slice(0, 7) <= to.slice(0, 7);

/** Passt mit dem heutigen Lieferdatum, sonst mit einem vor der Korrektur: Die Rechnung kannte vielleicht noch das alte */
const todayThenEarlier = (near: typeof inPeriod): Match[] => [
  (invoice, { date }) => near(invoice, date),
  (invoice, { earlierDates = [] }) => earlierDates.some((date) => near(invoice, date)),
];
const known =
  (match: Match): Match =>
  (invoice, delivery) =>
    delivery.recordedAt <= invoice.createdAt && match(invoice, delivery);

/**
 * Welche Lieferungen zu einer Rechnung gehören, das Nächste zuerst: die in ihrem Zeitraum, die in seinen Kalendermonaten (auf
 * der Rechnung steht etwa der Monatsletzte), sonst die ältesten. Was es beim Anlegen der Rechnung schon gab, geht vor, im
 * Monat auch als ältere Lieferung: Eine Rechnung vom 1. steht eher für den Vortag als für eine Lieferung, die erst danach
 * kam. Ausgeschlossen sind spätere nicht: Eine Integration berechnet oft beim Versand, und der Lieferschein wird erst danach
 * festgeschrieben.
 */
const ROUNDS: Match[] = [
  ...todayThenEarlier(inPeriod).map(known),
  ...todayThenEarlier(inPeriod),
  ...todayThenEarlier(inMonths).map(known),
  known(() => true),
  ...todayThenEarlier(inMonths),
  () => true,
];

/** Lieferungen einer Position, die keine Rechnung berechnet, älteste zuerst */
function uninvoiced(deliveries: readonly Delivery[], invoiced: readonly InvoicedQuantity[]): Delivery[] {
  // In der Reihenfolge, in der die Rechnungen entstanden: Eine spätere nimmt einer früheren keine Lieferung weg. Bei
  // gleichem Zeitpunkt zuerst, wessen Zeitraum früher endet; die andere kann auf spätere Lieferungen ausweichen
  const invoices = invoiced.toSorted((a, b) => a.createdAt - b.createdAt || a.to.localeCompare(b.to));
  const start = { rest: deliveries.toSorted((a, b) => a.date.localeCompare(b.date)), invoices };
  return ROUNDS.reduce((state, belongs) => {
    const open: InvoicedQuantity[] = [];
    const rest = state.invoices.reduce((left, invoice) => {
      const taken = take(left, invoice.quantity, (delivery) => belongs(invoice, delivery));
      if (taken.open > 0) open.push({ ...invoice, quantity: taken.open });
      return taken.rest;
    }, state.rest);
    return { rest, invoices: open };
  }, start).rest;
}

/**
 * Erstes und letztes Lieferdatum der Mengen, die eine Rechnung über Geliefertes berechnet; null ohne passende Lieferung.
 * Je Position verbraucht jede bestehende Rechnung (`invoiced`) zuerst die Lieferungen, die zu ihrem Zeitraum gehören (`ROUNDS`),
 * so bleibt nach einem Storno oder einer nachgetragenen Lieferung genau deren Tag offen. `chosen` nimmt die ältesten übrigen.
 */
export function deliveredPeriod(
  deliveries: readonly Delivery[],
  invoiced: readonly InvoicedQuantity[],
  chosen: ReadonlyMap<number, Millis>,
): { from: string; to: string } | null {
  const dates = [...chosen]
    .flatMap(([position, quantity]) => {
      const at = <T extends { position: number }>(rows: readonly T[]) => rows.filter((row) => row.position === position);
      return take(uninvoiced(at(deliveries), at(invoiced)), quantity, () => true).dates;
    })
    .toSorted();
  return dates.length ? { from: dates[0]!, to: dates.at(-1)! } : null;
}
