import { PRIVATENTNAHME, steuerDerBelegpositionen, type BasisPoints, type Cents, type DocumentRateAmount, type NettoSteuer } from "@haben/core";
import { type Basis, type PositionState, saetzeDerPositionen, speicherzeilen } from "./-beleg-positionen.ts";
import { entnahmenVon, nettoSteuer } from "./-beleg-privatanteil.ts";

type Satzbetrag = NettoSteuer & { taxRate: BasisPoints };

/*
 * Steuer einer Privatentnahme ohne Verweis (eigene Position): Gespeichert trägt sie ihren Teil der Steuer des Satzes. Er geht
 * beim nächsten Speichern mit, solange der Satz bleibt (docs/adr/privatanteil-rundung.md), sonst verteilt der Server neu.
 * Bliebe er stehen, ginge der ganze Unterschied an den Betrieb, als Vorsteuer auf den privaten Teil.
 */

/**
 * Die Positionen ohne die Steuer, die nicht mehr zu ihrem Satz passt. Ändert sich nur eine andere Position und rechnet Haben
 * die Steuer des Satzes aus den Positionen, gilt sie weiter, wenn sie zum Betrag im Feld passt. So bleibt das gespeicherte
 * Brutto der Entnahme.
 */
export function mitGeltenderSteuer(positionen: readonly PositionState[], saetze: readonly Satzbetrag[], basis: Basis): readonly PositionState[] {
  if (positionen.every((p) => p.tax === null)) return positionen;
  const gerechnet = saetzeDerPositionen(positionen, {}, basis);
  const neuVerteilt = neuVerteilteSaetze(positionen, saetze, basis);
  const gilt = (p: PositionState) => {
    if (neuVerteilt.has(p.taxRate)) return true;
    const satz = saetze.find((s) => s.taxRate === p.taxRate);
    if (satz?.net === p.imSatz?.net && satz?.tax === p.imSatz?.tax) return true;
    return satz?.tax === gerechnet?.find((s) => s.taxRate === p.taxRate)?.tax && nettoSteuer(p, basis)?.tax === p.tax;
  };
  return positionen.map((p) => (gilt(p) ? p : { ...p, tax: null }));
}

/**
 * Sätze mit „davon privat“, deren gespeicherte Steuern zusammen nicht mehr in die Steuer laut Beleg passen: Der Server
 * verteilt dort alle neu. Fiele nur die der eigenen Privatentnahme weg, passte die alte der Unterzeile wieder und bliebe.
 */
function neuVerteilteSaetze(positionen: readonly PositionState[], saetze: readonly Satzbetrag[], basis: Basis): Set<BasisPoints> {
  const zeilen = speicherzeilen(positionen, basis, entnahmenVon(positionen, basis));
  const steuern = steuerDerBelegpositionen(zeilen, saetze);
  return new Set(zeilen.flatMap((z, i) => (z.parentId !== null && z.tax !== null && z.tax !== steuern[i] ? [z.taxRate] : [])));
}

/** Steuer je Privatentnahme, wie der Server sie beim Speichern in Euro verteilt; Schlüssel ist die Position oder Unterzeile */
export function steuerDerEntnahmen(
  positionen: readonly PositionState[],
  basis: Basis,
  teile: ReturnType<typeof entnahmenVon>,
  saetze: readonly DocumentRateAmount[],
): Map<number, Cents> {
  const zeilen = speicherzeilen(positionen, basis, teile);
  const steuern = steuerDerBelegpositionen(zeilen, saetze);
  return new Map(zeilen.flatMap((z, i) => (z.category === PRIVATENTNAHME ? [[z.key, steuern[i]!] as const] : [])));
}
