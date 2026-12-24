import { addDays, formatEuro } from "@haben/core";
import { formatDate } from "./format.ts";

/* Anzeige der Kontoauszüge (#2546) */

type Zeitraum = { periodFrom: string; periodTo: string };

export function auszugName(a: Zeitraum & { number: string }): string {
  const zeitraum = `${formatDate(a.periodFrom)} – ${formatDate(a.periodTo)}`;
  return a.number ? `Auszug ${a.number} (${zeitraum})` : `Auszug ${zeitraum}`;
}

/** Endsaldo des nicht stornierten Auszugs, der unmittelbar vor diesem Zeitraum endet; null ohne einen solchen */
export function vorgaengerEnde<T extends Zeitraum & { id: string; closingBalance: number | null; cancelledAt: string | null }>(
  auszuege: readonly T[],
  { id, periodFrom }: { id: string | null; periodFrom: string },
): T["closingBalance"] {
  const davor = auszuege
    .filter((a) => a.id !== id && !a.cancelledAt && a.periodFrom < periodFrom && a.periodTo <= periodFrom && a.periodTo >= addDays(periodFrom, -1))
    .sort((a, b) => b.periodTo.localeCompare(a.periodTo))[0];
  return davor?.closingBalance ?? null;
}

/**
 * Ob ein Umsatz angehakt ist, solange die Person ihn nicht selbst an- oder abgewählt hat: am neuen Auszug die Vorauswahl
 * aus dem Zeitraum, am Entwurf der gespeicherte Stand. Ein Entwurf ohne Umsätze, wie ihn die REST-API anlegt (#3867),
 * bekommt die Vorauswahl wie ein neuer; so sind auch die Umsätze dabei, die erst nach dem Hochladen abgerufen wurden.
 */
export function auszugVorauswahl(auszug: { transactionIds: readonly string[] } | null, kandidat: { id: string; vorgewaehlt: boolean }): boolean {
  return auszug && auszug.transactionIds.length > 0 ? auszug.transactionIds.includes(kandidat.id) : kandidat.vorgewaehlt;
}

/**
 * Satz unter der Auswahl, solange an einem Entwurf ohne Umsätze noch Umsätze angehakt sind, die Haben vorgewählt und die
 * Person nicht selbst an- oder abgewählt hat (`vorgeschlagen`); null sonst
 */
export function auszugVorschlagHinweis(auszug: { transactionIds: readonly string[] } | null, vorgeschlagen: number): string | null {
  return auszug && auszug.transactionIds.length === 0 && vorgeschlagen > 0 ? "Vorschlag aus dem Zeitraum, noch nicht gespeichert." : null;
}

const mitVorzeichen = (cent: number) => `${cent > 0 ? "+" : "−"}${formatEuro(Math.abs(cent))}`;

/** Sätze zur Saldenprüfung; leer, wenn alles aufgeht oder Angaben fehlen */
export function saldenHinweise({ differenzEnde, differenzAnfang }: { differenzEnde: number | null; differenzAnfang: number | null }): string[] {
  return [
    differenzEnde !== null && `Anfangssaldo und Umsätze weichen um ${mitVorzeichen(differenzEnde)} vom Endsaldo ab.`,
    differenzAnfang !== null && `Der Anfangssaldo weicht um ${mitVorzeichen(differenzAnfang)} vom Endsaldo des Auszugs davor ab.`,
  ].filter((text): text is string => Boolean(text));
}
