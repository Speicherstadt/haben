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
}

/** Zählt zur Angebotssumme: nur normale Positionen */
export function countsInTotal(line: { kind: QuoteLineKind | null }): boolean {
  return line.kind === null;
}

/** Index der Hauptposition einer Alternative: die letzte normale Position davor, über weitere Alternativen hinweg */
function mainIndex(kinds: readonly (QuoteLineKind | null)[], index: number): number | null {
  if (kinds[index] !== "alternative") return null;
  // Steht davor eine weitere Alternative, hat sie dieselbe Hauptposition; die Tiefe ist die Zahl der Alternativen davor
  const before = kinds[index - 1];
  return before === null ? index - 1 : before === "alternative" ? mainIndex(kinds, index - 1) : null;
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
  const mains = kinds.map((_, i) => mainIndex(kinds, i));
  // Nummer je Position, die nicht als Alternative an einer Hauptposition hängt, in deren Reihenfolge
  const own = new Map(mains.flatMap((main, i) => (main === null ? [i] : [])).map((index, n) => [index, mainNumbers?.[n] ?? String(n + 1)]));
  // Zwischen einer Alternative und ihrer Hauptposition stehen nur deren übrige Alternativen: Der Abstand ergibt den Buchstaben
  return mains.map((main, i) => (main === null ? own.get(i)! : `${own.get(main)}${String.fromCharCode(97 + i - main - 1)}`));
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
  return alternativesEnd(kinds, index, index + 1);
}

/** Erste Stelle ab `from`, die keine Alternative der Position `index` ist; die Tiefe ist die Zahl ihrer Alternativen */
function alternativesEnd(kinds: Kinds, index: number, from: number): number {
  return from < kinds.length && mainIndex(kinds, from) === index ? alternativesEnd(kinds, index, from + 1) : from;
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
  for (const line of lines) {
    if (line.kind === "alternative" && alternativeMain(lines, line.position) === null) {
      return `Position ${line.position}: Eine Alternative steht unter ihrer Hauptposition`;
    }
  }
  if (lines.length > 0 && !lines.some(countsInTotal)) return "Mindestens eine Position muss zur Angebotssumme zählen";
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
