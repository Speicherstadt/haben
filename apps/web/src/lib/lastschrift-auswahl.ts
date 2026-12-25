import { DIRECT_DEBITS_PER_FILE, formatEuro } from "@haben/core";

/** Die Auswahlzeile unter Verkauf › Lastschriften (#2636) */

type Gewaehlt = { scheme: "CORE" | "B2B" };

/** Wie viele Dateien die Auswahl ergibt: CORE und B2B getrennt, je höchstens DIRECT_DEBITS_PER_FILE */
export const dateiAnzahl = (chosen: Gewaehlt[]) =>
  (["CORE", "B2B"] as const).reduce((files, scheme) => files + Math.ceil(chosen.filter((c) => c.scheme === scheme).length / DIRECT_DEBITS_PER_FILE), 0);

export function auswahlText(chosen: Gewaehlt[], total: number, hidden: number): string {
  const files = dateiAnzahl(chosen);
  return [
    `${chosen.length.toLocaleString("de-DE")} ausgewählt`,
    formatEuro(total),
    ...(files > 1 ? [`${files} Dateien`] : []),
    ...(hidden > 0 ? [`${hidden.toLocaleString("de-DE")} ausgeblendet, nicht dabei`] : []),
  ].join(" · ");
}
