// Gruppen von Positionen (#2259): eine Überschrift beginnt eine Gruppe, ihre Zwischensumme schließt sie
import type { LineLayout } from "./gliederung.ts";
import { listBlocks } from "./reihenfolge.ts";

/** Gliederung einer Position; `deductionOf` markiert einen Abzug einer Schlussrechnung */
type GroupLine = LineLayout & { deductionOf?: string | null | undefined };

/**
 * Gruppe je Position: laufende Nummer ab 0 oder null auf der obersten Ebene. Eine Überschrift beginnt eine Gruppe; die
 * Zwischensumme danach schließt sie, ohne läuft sie bis vor die nächste Überschrift. Eine Zwischensumme außerhalb einer
 * Gruppe gliedert nur, sie bildet keine. Abzüge einer Schlussrechnung hängt der Server ans Ende; sie stehen oben.
 */
export function lineGroups(lines: readonly GroupLine[]): (number | null)[] {
  const startsGroup = (line: GroupLine) => !line.deductionOf && Boolean(line.heading?.trim());
  // Laufende Nummer je Position, die eine Gruppe beginnt
  const numbers = new Map(lines.flatMap((line, i) => (startsGroup(line) ? [i] : [])).map((index, number) => [index, number]));
  // Ein Block endet vor einer Überschrift und einem Abzug und nach einer Zwischensumme; zur Gruppe gehört er, wenn sie mit ihm beginnt
  const blocks = listBlocks(lines.length, (i) => !startsGroup(lines[i]!) && !lines[i]!.deductionOf && !lines[i - 1]!.subtotalAfter);
  return blocks.flatMap(({ start, length }) => Array.from({ length }, () => numbers.get(start) ?? null));
}

/**
 * Nummern der Positionen auf dem Blatt und in der E-Rechnung (BT-126 ist ein Text). Ohne Gliederung 1, 2, 3; gegliedert
 * zählt eine Gruppe auf der obersten Ebene mit, ihre Positionen heißen 2.1, 2.2. Der Schalter gehört zum Beleg, damit
 * Belege, die Überschriften nur zur Gliederung nutzen, ihre Nummern behalten.
 */
export function positionNumbers(lines: readonly GroupLine[], grouped: boolean): string[] {
  if (!grouped) return lines.map((_, i) => String(i + 1));
  const groups = lineGroups(lines);
  // Ein Block ist eine Position auf der obersten Ebene oder eine Gruppe; er trägt eine Nummer der obersten Ebene
  const blocks = listBlocks(groups.length, (i) => groups[i] !== null && groups[i] === groups[i - 1]);
  return blocks.flatMap(({ start, length }, k) => (groups[start] === null ? [String(k + 1)] : Array.from({ length }, (_, j) => `${k + 1}.${j + 1}`)));
}

/** Nummer der Gruppe zu einer Positionsnummer: „2“ aus „2.1“; null auf der obersten Ebene */
export const groupNumber = (pos: string): string | null => (pos.includes(".") ? pos.slice(0, pos.indexOf(".")) : null);
