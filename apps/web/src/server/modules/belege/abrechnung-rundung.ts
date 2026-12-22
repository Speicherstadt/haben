import { gemischteVorzeichen, type Cents } from "@haben/core";
import { betraegeJeSatz } from "./belegbetraege.ts";
import type { AbrechnungMerker, Betragszeile } from "./extraction-abrechnung.ts";

/*
 * Was bei einer Abrechnung über einen Zeitraum (extraction-abrechnung.ts) noch Rundung ist und was die Vorzeichen der Kosten
 * über die Richtung des Betrags sagen.
 */

/** Was von den Kosten zu buchen ist und was schon gezahlt war */
export type Differenz = Pick<AbrechnungMerker, "betrag" | "zahlungen">;

/**
 * Sind die Kosten eines Steuersatzes zusammen im Minus und die eines anderen im Plus? Dann gibt es kein Verhältnis, nach dem
 * die Differenz fällt: Bei 100,00 € und −90,00 € trüge der eine Satz das Zehnfache. Geraten wird nicht, die Auslesung
 * bleibt stehen, und das Speichern lehnt ab.
 */
export function saetzeGegenlaeufig(kosten: readonly Betragszeile[]): boolean {
  return gemischteVorzeichen(betraegeJeSatz(kosten).map((a) => a.net));
}

/**
 * Bis hierher gilt ein Rest ohne Vorauszahlung als Rundung des Belegs: Rundet er die Steuer je Zeile und hat die Auslesung
 * keine Zeilen gelesen, kennt Haben ihre Zahl nicht; hundert Zeilen zu einem halben Cent sind 50 Cent.
 */
const RUNDUNG_OHNE_ZAHLUNG: Cents = 50;

/**
 * Was Runden ausmacht: Haben rundet die Steuer je Position und je Satz (`steuer`, bis zu einem halben Cent für jede davon).
 * Bis `erlaubt` gilt ein Rest noch als Rundung des Belegs und wird nicht verteilt.
 */
export function rundung(kosten: readonly Betragszeile[], zahlungen: readonly Cents[]): { steuer: Cents; erlaubt: Cents } {
  const steuer = Math.ceil((kosten.length + new Set(kosten.map((k) => k.taxRate)).size) / 2);
  return { steuer, erlaubt: zahlungen.some((z) => z !== 0) ? steuer : Math.max(steuer, RUNDUNG_OHNE_ZAHLUNG) };
}

/**
 * Stehen die Zeilen mit anderem Vorzeichen da als der Betrag, etwa bei einem Storno ohne Minus an den Zeilen? Stehen Sätze im
 * Plus und im Minus nebeneinander, sagt das Vorzeichen einer kleinen Summe das nicht, es kann von einer Rundung kommen:
 * 119,00 € und −119,01 € gegen 0,02 € laut Beleg sind kein Storno. Dann gilt, was an den Zeilen steht.
 */
export function gedreht(zeilen: readonly Betragszeile[], summe: Cents, { betrag: gross, zahlungen }: Differenz): boolean {
  if (Math.sign(summe) === Math.sign(gross)) return false;
  return !saetzeGegenlaeufig(zeilen) || Math.min(Math.abs(summe), Math.abs(gross)) > rundung(zeilen, zahlungen).erlaubt;
}
