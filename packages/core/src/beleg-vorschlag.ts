import { type ExpenseCategory, PRIVATENTNAHME } from "./kontenplan.ts";
import { mostFrequent } from "./matching.ts";

/*
 * Vorschläge für einen Beleg aus den gebuchten Belegen desselben Lieferanten (#295), ohne KI-Modell: Die Kategorie
 * nimmt Haben schon lange von dort (die häufigste, documents.ts supplierCategory); dazu kommt die Bezahlung. Haben bucht
 * nie von selbst, der Beleg bleibt „Zu prüfen“, bis er bestätigt ist.
 */

export type Zahlweg = "bank" | "privat" | "kasse";

/**
 * Bezahlung aus früheren Belegen desselben Lieferanten: die häufigste, aber nur, wenn sie mindestens zweimal vorkam und
 * mehr als die Hälfte der Belege ausmacht. Anders als die Kategorie hat die Bezahlung eine gute Vorgabe (Geschäftskonto);
 * ein einzelner privat bezahlter Beleg soll sie nicht umstellen. `last` ist der Zeitpunkt der letzten Buchung so (ISO).
 */
export function gelernteBezahlung(
  rows: { value: Zahlweg; count: number; last: string }[],
): { value: Zahlweg; count: number; total: number; last: string } | null {
  const top = mostFrequent(rows);
  return top && top.count >= 2 && top.count * 2 > top.total ? top : null;
}

/**
 * Beschreibung einer Position zum Vergleich mit früheren (#3636): nur die Buchstaben, klein geschrieben, damit
 * „Anzeigengebühr 11/2026“ und „ANZEIGENGEBÜHR (12.2026)“ gleich sind. Leer, wenn kein Buchstabe übrig bleibt.
 */
export const positionsText = (beschreibung: string): string => beschreibung.normalize("NFKC").toLowerCase().replace(/\P{L}/gu, "");

/**
 * Kategorie je Beschreibung (`positionsText`) aus gebuchten Positionen eines Lieferanten: die häufigste, bei Gleichstand die
 * zuletzt gebuchte. Eine Privatentnahme zählt in `total` mit, ist aber keine Kategorie eines Belegs und nie der Vorschlag.
 */
export function gelerntePositionen(
  rows: readonly { description: string; value: ExpenseCategory; count: number; last: string }[],
): Map<string, { value: ExpenseCategory; count: number; total: number; last: string }> {
  const jeText = new Map<string, Map<ExpenseCategory, { value: ExpenseCategory; count: number; last: string }>>();
  for (const { description, value, count, last } of rows) {
    const text = positionsText(description);
    if (!text) continue;
    const jeKategorie = jeText.get(text) ?? new Map<ExpenseCategory, { value: ExpenseCategory; count: number; last: string }>();
    const bisher = jeKategorie.get(value);
    jeKategorie.set(value, { value, count: count + (bisher?.count ?? 0), last: bisher && bisher.last > last ? bisher.last : last });
    jeText.set(text, jeKategorie);
  }
  return new Map(
    [...jeText].flatMap(([text, jeKategorie]) => {
      const alle = [...jeKategorie.values()];
      const total = alle.reduce((summe, { count }) => summe + count, 0);
      const top = mostFrequent(
        alle.filter(({ value }) => value !== PRIVATENTNAHME),
        total,
      );
      return top ? [[text, top] as const] : [];
    }),
  );
}
