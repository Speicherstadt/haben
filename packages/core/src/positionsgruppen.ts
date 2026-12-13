// Gruppen von Positionen (#2259): eine Überschrift beginnt eine Gruppe, ihre Zwischensumme schließt sie
import type { LineLayout } from "./gliederung.ts";

/** Gliederung einer Position; `deductionOf` markiert einen Abzug einer Schlussrechnung */
type GroupLine = LineLayout & { deductionOf?: string | null | undefined };

/**
 * Gruppe je Position: laufende Nummer ab 0 oder null auf der obersten Ebene. Eine Überschrift beginnt eine Gruppe; die
 * Zwischensumme danach schließt sie, ohne läuft sie bis vor die nächste Überschrift. Eine Zwischensumme außerhalb einer
 * Gruppe gliedert nur, sie bildet keine. Abzüge einer Schlussrechnung hängt der Server ans Ende; sie stehen oben.
 */
export function lineGroups(lines: readonly GroupLine[]): (number | null)[] {
  let groups = 0;
  let open: number | null = null;
  return lines.map((line) => {
    if (line.deductionOf) {
      open = null;
      return null;
    }
    if (line.heading?.trim()) open = groups++;
    const group = open;
    if (line.subtotalAfter) open = null;
    return group;
  });
}

/**
 * Nummern der Positionen auf dem Blatt und in der E-Rechnung (BT-126 ist ein Text). Ohne Gliederung 1, 2, 3; gegliedert
 * zählt eine Gruppe auf der obersten Ebene mit, ihre Positionen heißen 2.1, 2.2. Der Schalter gehört zum Beleg, damit
 * Belege, die Überschriften nur zur Gliederung nutzen, ihre Nummern behalten.
 */
export function positionNumbers(lines: readonly GroupLine[], grouped: boolean): string[] {
  if (!grouped) return lines.map((_, i) => String(i + 1));
  const groups = lineGroups(lines);
  let top = 0;
  let inGroup = 0;
  return groups.map((group, i) => {
    if (group === null) return String(++top);
    if (group !== groups[i - 1]) {
      top++;
      inGroup = 0;
    }
    return `${top}.${++inGroup}`;
  });
}

/** Nummer der Gruppe zu einer Positionsnummer: „2“ aus „2.1“; null auf der obersten Ebene */
export const groupNumber = (pos: string): string | null => (pos.includes(".") ? pos.slice(0, pos.indexOf(".")) : null);
