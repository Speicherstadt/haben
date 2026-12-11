import { formatDecimal, formatEuro, formatTaxRate, parseEuro, type BasisPoints, type Cents } from "@haben/core";
import type { SteuerLautBeleg } from "./-beleg-positionen.ts";

/*
 * Sätze laut Beleg ohne Position (#1975): In den Summen steht je Satz der Positionen eine Zeile mit der Steuer laut Beleg.
 * Daneben kann ein Satz stehen, den keine Position hat: von der Auslesung gelesen („Satz falsch ausgelesen“, die KI las
 * 7 %, die Positionen haben 19 %) oder über „Steuersatz vom Beleg“ angelegt. Sein Satz lässt sich in der Auswahl ändern, die
 * Zeile mit dem Mülleimer entfernen. Gebucht wird nur, was zu Positionen gehört; solange so eine Zeile einen Betrag trägt, hält
 * Haben vor dem Buchen an. Ein gelesener Satz, der korrigiert oder entfernt ist, fällt beim Speichern aus der Auslesung
 * (`lautBelegVerworfen`), sonst käme er beim Öffnen wieder.
 */

/** Sätze, die „Steuersatz vom Beleg“ anbietet, in dieser Reihenfolge */
export const SAETZE_VOM_BELEG: readonly BasisPoints[] = [1900, 700, 0];

/** Was das Formular zu den Sätzen ohne Position hält */
export interface SaetzeVomBeleg {
  /** Sätze laut Beleg, die als eigene Zeile stehen, auch wenn keine Position sie hat */
  zusatz: BasisPoints[];
  steuer: SteuerLautBeleg;
  /** Gelesene Sätze, die korrigiert oder entfernt sind */
  verworfen: BasisPoints[];
}

/**
 * Beim Öffnen: Alle gelesenen Sätze können als Zeile ohne Position stehen. Eine Zeile steht, solange keine Position den Satz
 * hat (`ohnePosition`), auch wenn erst eine Korrektur im Formular den Satz der Position ändert; so zeigt das Formular vor
 * und nach dem Speichern dieselben Zeilen. Die gelesene Steuer liegt bereit für die Sätze ohne Beträge am Beleg, die der
 * anderen steht in deren Zeile. Bei § 13b und Erwerb rechnet Haben die Steuer selbst, am gebuchten Beleg zählt nur das
 * Gebuchte: dann keine.
 */
export function gelesenOhnePosition(
  gelesen: { steuer: Record<number, Cents> } | null,
  saetzeDesBelegs: readonly BasisPoints[],
  ohne: boolean,
): { zusatz: BasisPoints[]; steuer: SteuerLautBeleg } {
  if (!gelesen || ohne) return { zusatz: [], steuer: {} };
  const zusatz = Object.keys(gelesen.steuer)
    .map(Number)
    .sort((a, b) => b - a);
  const ohneBetraege = zusatz.filter((satz) => !saetzeDesBelegs.includes(satz));
  return { zusatz, steuer: Object.fromEntries(ohneBetraege.map((satz) => [satz, formatDecimal(gelesen.steuer[satz]!)])) };
}

/** Die Zeilen ohne Position, in der Reihenfolge, in der sie angelegt sind, jeder Satz einmal */
export const ohnePosition = (zusatz: readonly BasisPoints[], saetzeDerPositionen: readonly BasisPoints[]) => [
  ...new Set(zusatz.filter((satz) => !saetzeDerPositionen.includes(satz))),
];

/** Der erste Satz, der noch keine Zeile hat; null, wenn alle da sind */
export function naechsterSatz(gezeigt: readonly BasisPoints[]): BasisPoints | null {
  return SAETZE_VOM_BELEG.find((satz) => !gezeigt.includes(satz)) ?? null;
}

/** Ein gelesener Satz fällt beim Speichern aus der Auslesung; ein angelegter geht einfach weg */
const verwerfen = (verworfen: readonly BasisPoints[], satz: BasisPoints, gelesen: readonly BasisPoints[]) =>
  gelesen.includes(satz) && !verworfen.includes(satz) ? [...verworfen, satz] : [...verworfen];

/** Zeile ohne Position entfernen (Mülleimer) */
export function satzEntfernen(stand: SaetzeVomBeleg, satz: BasisPoints, gelesen: readonly BasisPoints[]): SaetzeVomBeleg {
  const { [satz]: _weg, ...steuer } = stand.steuer;
  return { zusatz: stand.zusatz.filter((s) => s !== satz), steuer, verworfen: verwerfen(stand.verworfen, satz, gelesen) };
}

/**
 * Satz einer Zeile ohne Position ändern: Die Steuer laut Beleg zieht mit. Hat der neue Satz Positionen, steht sie danach in
 * deren Zeile. Ein Satz, der schon eine Steuer laut Beleg trägt, ist kein Ziel (`zielFrei`).
 */
export function satzAendern(stand: SaetzeVomBeleg, alt: BasisPoints, neu: BasisPoints, gelesen: readonly BasisPoints[]): SaetzeVomBeleg {
  if (alt === neu || !zielFrei(stand.steuer, neu)) return stand;
  const { [alt]: wert, ...steuer } = stand.steuer;
  return {
    zusatz: stand.zusatz.map((s) => (s === alt ? neu : s)),
    steuer: wert === undefined ? steuer : { ...steuer, [neu]: wert },
    verworfen: verwerfen(stand.verworfen, alt, gelesen).filter((s) => s !== neu),
  };
}

/** Lässt sich die Steuer laut Beleg auf diesen Satz legen, ohne eine eingetragene zu überschreiben? */
export const zielFrei = (steuer: SteuerLautBeleg, satz: BasisPoints) => !steuer[satz]?.trim();

/** Fehler einer Zeile ohne Position; ohne Betrag keiner, sie zählt dann nicht */
export function ohnePositionFehler(satz: BasisPoints, text: string | undefined): string | null {
  if (!text?.trim()) return null;
  if (parseEuro(text) === null) return "Umsatzsteuer laut Beleg ist kein gültiger Betrag.";
  return `${formatTaxRate(satz)} hat keine Position. ${ohnePositionWege(satz)}`;
}

/** Was hilft: Gehört der Satz zu einer Position, fehlt sie; sonst ist er falsch gelesen oder überflüssig */
export const ohnePositionWege = (satz: BasisPoints) => `Leg eine Position mit ${formatTaxRate(satz)} an, ändere den Satz laut Beleg oder entferne die Zeile.`;

/** Schlüssel des Fehlers je Satz ohne Position, für useSubmitCheck */
export const ohnePositionSchluessel = (satz: BasisPoints) => `steuer-ohne-position-${satz}`;

/** Steht in „laut Beleg“ der Wert, den die Auslesung gelesen hat (lautBelegGelesen auf dem Server)? */
export function istAusgelesen(
  gelesen: { gesamt: Cents | null; steuer: Record<number, Cents> } | null,
  f: { gesamt: string; steuerLautBeleg: SteuerLautBeleg },
  feld: BasisPoints | "gesamt",
): boolean {
  if (!gelesen) return false;
  const text = feld === "gesamt" ? f.gesamt : (f.steuerLautBeleg[feld] ?? "");
  const wert = feld === "gesamt" ? gelesen.gesamt : gelesen.steuer[feld];
  return wert !== null && wert !== undefined && text.trim() !== "" && parseEuro(text) === wert;
}

/** Betrag in den Summen: in Euro mit Zeichen, in Fremdwährung mit dem Code */
export const summenBetrag = (f: { foreign: boolean; currencyCode: string }, cents: Cents) =>
  f.foreign ? `${formatDecimal(cents)}\u00a0${f.currencyCode}` : formatEuro(cents);
