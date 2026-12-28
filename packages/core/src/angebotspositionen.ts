/*
 * Optionale und alternative Positionen im Angebot, nach dem Vorbild von Lexware Office („Optionale und alternative
 * Positionen in Angeboten nutzen“, help.lexware.de Artikel 547989):
 *
 * - Optionale Positionen sind Zusatzleistungen, die der Kunde einzeln dazu bestellen kann.
 * - Eine Alternative steht unter ihrer Hauptposition (der normalen Position davor); der Kunde nimmt genau eine Variante,
 *   die Hauptposition oder eine ihrer Alternativen.
 *
 * Beide zählen nicht zur Angebotssumme. Beim Übernehmen in Rechnung oder Auftragsbestätigung wählt man aus; nicht gewählte
 * Positionen entfallen, gewählte stehen dort als normale Positionen.
 *
 * Laufende Positionen (#4218) stehen mit eigener Summe daneben und werden nach der Zusage zur wiederkehrenden Rechnung.
 */

import type { LineLayout } from "./gliederung.ts";
import { positionNumbers } from "./positionsgruppen.ts";

export const QUOTE_LINE_KINDS = ["optional", "alternative"] as const;

/** null = normale Position, die zur Summe zählt */
export type QuoteLineKind = (typeof QUOTE_LINE_KINDS)[number];

export const QUOTE_LINE_KIND_LABEL: Record<QuoteLineKind, string> = { optional: "Optional", alternative: "Alternative" };

interface KindLine {
  position: number;
  kind: QuoteLineKind | null;
  recurring?: boolean | null;
  /** Positionsrabatt, im Entwurf bzw. aus der Datenbank */
  discount?: unknown;
  discountPercent?: number | null;
  discountAmount?: number | null;
}

/** Zählt zur einmaligen Angebotssumme: nur normale, nicht laufende Positionen */
export function countsInTotal(line: { kind: QuoteLineKind | null; recurring?: boolean | null }): boolean {
  return line.kind === null && !line.recurring;
}

/** Index der Hauptposition einer Alternative: die letzte normale Position davor, über weitere Alternativen hinweg */
function mainIndex(kinds: readonly (QuoteLineKind | null)[], index: number): number | null {
  if (kinds[index] !== "alternative") return null;
  for (let i = index - 1; i >= 0; i--) {
    if (kinds[i] === null) return i;
    if (kinds[i] !== "alternative") return null;
  }
  return null;
}

/** Hauptposition einer Alternative: die letzte normale Position davor, über weitere Alternativen hinweg; sonst null */
export function alternativeMain<T extends KindLine>(lines: T[], position: number): number | null {
  const main = mainIndex(
    lines.map((l) => l.kind),
    lines.findIndex((l) => l.position === position),
  );
  return main === null ? null : lines[main]!.position;
}

/**
 * Verschieben im Editor (#358): Eine Alternative hängt am Block ihrer Hauptposition und wandert mit ihr; eine ohne
 * Hauptposition davor steht für sich. Für `listBlocks` aus reihenfolge.ts.
 */
export function continuesQuoteBlock(kinds: readonly (QuoteLineKind | null)[], index: number): boolean {
  return mainIndex(kinds, index) !== null;
}

type Kinds = readonly (QuoteLineKind | null)[];

/**
 * Nummern wie auf dem Blatt: Alternativen tragen die Nummer ihrer Hauptposition mit Buchstaben (1a, 1b), die übrigen
 * Positionen der Reihe nach `mainNumbers` (etwa „2.1“ in einer Gruppe, #2259), ohne Angabe fortlaufend 1, 2, 3
 */
export function quoteLineNumbers(kinds: Kinds, mainNumbers?: readonly string[]): string[] {
  const numbers: string[] = [];
  let next = 0;
  let letters = 0;
  kinds.forEach((_, i) => {
    const main = mainIndex(kinds, i);
    if (main === null) {
      numbers.push(mainNumbers?.[next] ?? String(next + 1));
      next++;
      letters = 0;
    } else numbers.push(`${numbers[main]}${String.fromCharCode(97 + letters++)}`);
  });
  return numbers;
}

/**
 * Nummern im Angebot, auf Wunsch gegliedert (#2259): Die Hauptpositionen zählen nach Gruppen (2.1), ihre Alternativen
 * hängen den Buchstaben an (2.1a). Eine Zwischensumme hinter der letzten Alternative schließt die Gruppe ihrer Hauptposition.
 */
export function groupedQuoteLineNumbers(
  lines: readonly { kind?: QuoteLineKind | null; heading?: string | null; subtotalAfter?: boolean }[],
  grouped: boolean,
): string[] {
  const kinds = lines.map((l) => l.kind ?? null);
  if (!grouped) return quoteLineNumbers(kinds);
  const mains: LineLayout[] = [];
  lines.forEach((line, i) => {
    if (mainIndex(kinds, i) === null) mains.push({ heading: line.heading ?? "", subtotalAfter: line.subtotalAfter ?? false });
    else if (line.subtotalAfter) mains.at(-1)!.subtotalAfter = true;
  });
  return quoteLineNumbers(kinds, positionNumbers(mains, true));
}

/** Stelle für eine neue Alternative zur Position `index`: hinter deren letzter Alternative */
export function alternativeInsertIndex(kinds: Kinds, index: number): number {
  let end = index + 1;
  while (end < kinds.length && mainIndex(kinds, end) === index) end++;
  return end;
}

/** „Als optional anbieten“: nur an einer normalen Position, und nicht an der letzten, die zur Summe zählt */
export function canOfferAsOptional(kinds: Kinds, index: number): boolean {
  return kinds[index] === null && kinds.filter((k) => k === null).length > 1;
}

/** Art ändern; wird eine Hauptposition optional, werden ihre Alternativen es auch, jede für sich */
export function withQuoteLineKind(kinds: Kinds, index: number, kind: QuoteLineKind | null): (QuoteLineKind | null)[] {
  return kinds.map((k, i) => (i === index || (kind === "optional" && kinds[index] === null && mainIndex(kinds, i) === index) ? kind : k));
}

/** Arten nach dem Löschen der Position `index`; war sie Hauptposition, rückt ihre erste Alternative an ihre Stelle */
export function withoutQuoteLine(kinds: Kinds, index: number): (QuoteLineKind | null)[] {
  const promote = kinds[index] === null && mainIndex(kinds, index + 1) === index;
  return kinds.filter((_, i) => i !== index).map((k, i) => (promote && i === index ? null : k));
}

/** Alternativen, die in der Gruppe ihrer Hauptposition nach der Alternative `index` stehen */
export function followingAlternatives(kinds: Kinds, index: number): number[] {
  const main = mainIndex(kinds, index);
  if (main === null) return [];
  const end = alternativeInsertIndex(kinds, main);
  return Array.from({ length: end - index - 1 }, (_, i) => index + 1 + i);
}

/**
 * Reihenfolge, wenn die Alternative `index` als eigene Position hinter die Gruppe ihrer Hauptposition wandert; die übrigen
 * Alternativen bleiben bei der Hauptposition. Die Art der gewanderten Position setzt der Aufrufer auf null.
 */
export function alternativeOutOrder(kinds: Kinds, index: number): number[] {
  const end = alternativeInsertIndex(kinds, mainIndex(kinds, index) ?? index);
  const order = kinds.map((_, i) => i).filter((i) => i !== index);
  order.splice(end - 1, 0, index);
  return order;
}

/** Entfernen geht, solange danach noch eine Position zur Summe zählt (die erste Alternative rückt dafür nach) */
export function canRemoveQuoteLine(kinds: Kinds, index: number): boolean {
  return withoutQuoteLine(kinds, index).includes(null);
}

/** Aufbau prüfen: Alternativen direkt unter ihrer Hauptposition, mindestens eine Position zählt; null = in Ordnung */
export function quoteLineKindProblem<T extends KindLine>(lines: T[]): string | null {
  // Wiederkehrende Rechnungen kennen keinen Positionsrabatt: Er ginge beim Anlegen der Vorlage verloren (#4218)
  const rabattiert = lines.find((l) => l.recurring && (l.discount || l.discountPercent || l.discountAmount));
  if (rabattiert) return `Position ${rabattiert.position}: Eine laufende Position hat keinen Rabatt, trag den Preis abzüglich Rabatt ein`;
  for (const line of lines) {
    if (line.recurring && line.kind !== null) return `Position ${line.position}: Eine laufende Position ist weder optional noch Alternative`;
    const main = line.kind === "alternative" ? alternativeMain(lines, line.position) : null;
    if (line.kind === "alternative" && (main === null || lines.find((l) => l.position === main)?.recurring)) {
      return `Position ${line.position}: Eine Alternative steht unter ihrer Hauptposition`;
    }
  }
  if (lines.length > 0 && !lines.some((l) => l.kind === null)) return "Mindestens eine Position muss zur Angebotssumme zählen";
  return null;
}

/** Auswahl prüfen: gewählte Positionen (optionale und Alternativen) gehören zum Angebot, je Hauptposition eine Alternative */
export function choiceProblem<T extends KindLine>(lines: T[], chosen: number[]): string | null {
  const mains = new Set<number>();
  for (const position of chosen) {
    const line = lines.find((l) => l.position === position);
    if (!line) return `Position ${position} gibt es im Angebot nicht`;
    if (line.kind === null) return `Position ${position} ist weder optional noch Alternative`;
    if (line.kind === "alternative") {
      const main = alternativeMain(lines, position)!;
      if (mains.has(main)) return `Zu Position ${main} ist nur eine Alternative wählbar`;
      mains.add(main);
    }
  }
  return null;
}

/**
 * Positionen für Rechnung und Auftragsbestätigung nach der Auswahl: normale Positionen, außer eine ihrer Alternativen ist
 * gewählt (dann steht diese an ihrer Stelle), dazu die gewählten optionalen. Ohne Auswahl die Hauptpositionen.
 */
export function chosenLines<T extends KindLine>(lines: T[], chosen: number[]): T[] {
  const picked = new Set(chosen);
  const replaced = new Set(lines.filter((l) => l.kind === "alternative" && picked.has(l.position)).map((l) => alternativeMain(lines, l.position)));
  return lines.filter((l) => (l.kind === null ? !replaced.has(l.position) : picked.has(l.position)));
}
