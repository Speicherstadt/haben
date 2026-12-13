import { formatTaxRate } from "@haben/core";
import { gesamtLautBeleg, restFehlt } from "./-beleg-positionen.ts";
import { saetzeOhnePosition } from "./-beleg-pruefung.ts";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Was der Live-Bereich der Summen ansagt (WCAG 4.1.3): den Zustand des Abgleichs ohne Betrag, damit er nur spricht, wenn der
 * Abgleich kippt und nicht bei jeder Ziffer. Bei einer Abrechnung über einen Zeitraum (#3005) sind es zwei Proben — die
 * Positionen gegen die Kosten des Zeitraums und der Betrag gegen den Saldo.
 */

/** Sätze ohne Position, in denen ein Betrag steht; an ihnen hält das Buchen an */
export const saetzeOhnePositionMitBetrag = (f: DocumentFormState) =>
  saetzeOhnePosition(f, Boolean(f.reverseCharge)).filter((satz) => f.steuerLautBeleg[satz]?.trim());

/** Zustand des Abgleichs für den Live-Bereich, ohne Betrag; leer, solange nichts zu vergleichen ist */
export function abgleichZustand(f: DocumentFormState): string {
  const { rest, restBetrag, abrechnung, gesamt, error, saetze } = f;
  const fehler = error("gesamt");
  if (fehler) return fehler;
  // Abrechnung über einen Zeitraum (#3005): Kosten und Betrag, getrennt angesagt
  if (abrechnung) {
    if (rest === null || rest === undefined) return "";
    return rest === 0 && (restBetrag === null || restBetrag === 0)
      ? "Kosten und Betrag stimmen mit der Abrechnung"
      : "Die Kosten oder der Betrag weichen von der Abrechnung ab";
  }
  if (!gesamt.trim()) return "Ohne Gesamt vom Beleg prüft Haben nichts nach.";
  if (rest === null || saetze === null) return "";
  // Wie RestBox: Ein Satz ohne Position mit Betrag hält das Buchen an, dann stimmt es nicht
  const ohne = saetzeOhnePositionMitBetrag(f);
  if (rest === 0 && ohne.length > 0) return ohne.map((satz) => `${formatTaxRate(satz)} hat keine Position`).join(", ");
  if (rest === 0) return "Stimmt mit dem Beleg";
  return restFehlt(rest, gesamtLautBeleg(gesamt) ?? 0) ? "Noch nicht alles verteilt" : "Zu viel verteilt";
}
