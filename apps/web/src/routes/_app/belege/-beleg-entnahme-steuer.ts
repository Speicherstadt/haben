import { PRIVATENTNAHME, steuerDerBelegpositionen, type BasisPoints, type Cents, type DocumentRateAmount, type NettoSteuer } from "@haben/core";
import { type Basis, type PositionState, saetzeDerPositionen, speicherzeilen } from "./-beleg-positionen.ts";
import { type entnahmenVon, nettoSteuer } from "./-beleg-privatanteil.ts";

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
  const gilt = (p: PositionState) => {
    const satz = saetze.find((s) => s.taxRate === p.taxRate);
    if (!satz || (satz.net === p.imSatz?.net && satz.tax === p.imSatz.tax)) return true;
    return satz.tax === gerechnet?.find((s) => s.taxRate === p.taxRate)?.tax && nettoSteuer(p, basis)?.tax === p.tax;
  };
  return positionen.map((p) => (gilt(p) ? p : { ...p, tax: null }));
}

/** Steuer je Privatentnahme ohne Verweis, wie der Server sie beim Speichern in Euro verteilt; Schlüssel ist die Position */
export function steuerFreierEntnahmen(
  positionen: readonly PositionState[],
  basis: Basis,
  teile: ReturnType<typeof entnahmenVon>,
  saetze: readonly DocumentRateAmount[],
): Map<number, Cents> {
  if (!positionen.some((p) => p.parentKey === null && p.category === PRIVATENTNAHME)) return new Map();
  const zeilen = speicherzeilen(positionen, basis, teile);
  const steuern = steuerDerBelegpositionen(zeilen, saetze);
  return new Map(zeilen.flatMap((z, i) => (z.category === PRIVATENTNAHME && z.parentId === null ? [[z.key, steuern[i]!] as const] : [])));
}
