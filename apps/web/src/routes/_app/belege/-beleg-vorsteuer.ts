import {
  istGegenstand,
  privatSatz,
  saetzeOhneVorsteuerabzug,
  steuerDerBelegpositionen,
  unterMindestnutzung,
  type BasisPoints,
  type DocumentRateAmount,
  type NettoSteuer,
} from "@haben/core";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { speicherzeilen, type Basis, type PositionState } from "./-beleg-positionen.ts";
import { entnahmenJeSatz, entnahmenVon } from "./-beleg-privatanteil.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

export const RUNDUNG_MINDESTNUTZUNG =
  "Die Rundung auf Cent würde den Vorsteuerabzug ändern. Prüfe Betrag und Steuer laut Beleg oder wähle Privatentnahme für die ganze Position.";

/** Derselbe Privatanteil für die Vorsteuervorschau und den Hinweis an der einzelnen Position. */
export function vorsteuerVorschau(
  f: DocumentFields,
  rowState: DocumentRows,
  data: Detail,
  locked: boolean,
  foreign: boolean,
  belegt: PositionState[],
  parsed: readonly DocumentRateAmount[],
) {
  const { positionen } = rowState;
  const basis = f.reverseCharge ? "netto" : rowState.basis;
  const schluessel = new Set(belegt.map((p) => p.key));
  const zaehlt = (p: PositionState) => schluessel.has(p.key);
  const teile = entnahmenVon(positionen, basis, zaehlt);
  const { unterGrenze, rundungsfehler } = mindestnutzungImFormular(positionen, teile, basis, foreign, parsed);
  const saetze = [...new Set(unterGrenze.values())];
  return {
    entnahmen: entnahmenJeSatz(positionen, basis, zaehlt, teile),
    unterGrenze,
    rundungsfehler,
    privateShareAmBeleg: data.privatanteilAmBeleg ? data.document.privateShare : 0,
    vorsteuerBeleg: {
      value: f.vorsteuerAnteil,
      company: data,
      booked: locked,
      storedDeduction: data.document.vorsteuerAbzug,
      prozentAmBeleg: data.privatanteilAmBeleg,
      saetzeOhneAbzug: [...saetzeOhneVorsteuerabzug(belegt), ...saetze],
      unterGrenze: saetze,
    },
  };
}

/**
 * Die eingegebene Nutzung entscheidet. Ergäben die gespeicherten Cent nach dem Öffnen die andere Seite der Grenze,
 * hält Speichern an. Bei 34,99 € etwa runden 90 % und 90,01 % auf dieselben 31,49 €. Auch die Steuer laut Beleg kann
 * die Grenze um einen Cent verschieben, daher wie beim Speichern auf die Positionen verteilen.
 */
function mindestnutzungImFormular(
  positionen: readonly PositionState[],
  teile: ReadonlyMap<number, NettoSteuer | null>,
  basis: Basis,
  fremd: boolean,
  saetze: readonly DocumentRateAmount[],
) {
  const unterGrenze = new Map<number, BasisPoints>();
  const rundungsfehler = new Set<number>();
  if (!teile.size || !positionen.some((p) => istGegenstand(p.category))) return { unterGrenze, rundungsfehler };
  const zeilen = speicherzeilen(positionen, basis, teile);
  const steuern = fremd ? [] : steuerDerBelegpositionen(zeilen, saetze);
  const betrag = (i: number) => zeilen[i]!.net + (steuern[i] ?? 0);
  for (const [i, zeile] of zeilen.entries()) {
    if (!zeile.parentId || !zeile.taxRate) continue;
    const kategorie = zeilen[zeile.parentId - 1]!.category;
    if (!istGegenstand(kategorie)) continue;
    const anteil = positionen.find((p) => p.key === zeile.key)!;
    const nachBetrag = unterMindestnutzung(kategorie, betrag(zeile.parentId - 1) + betrag(i), betrag(i), fremd ? zeile.taxRate : undefined);
    const prozent = anteil.fest ? null : privatSatz(anteil.prozent);
    const ausgeschlossen = prozent === null ? nachBetrag : prozent > 90;
    if (ausgeschlossen) unterGrenze.set(anteil.key, zeile.taxRate);
    if (ausgeschlossen !== nachBetrag) rundungsfehler.add(anteil.key);
  }
  return { unterGrenze, rundungsfehler };
}
