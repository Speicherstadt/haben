import { PRIVATENTNAHME, steuerDerBelegpositionen, taxOf, type BasisPoints, type Cents, type DocumentRateAmount, type NettoSteuer } from "@haben/core";
import { type Basis, type PositionState, saetzeDerPositionen, speicherzeilen } from "./-beleg-positionen.ts";
import { type entnahmenVon, festAusBetrag, nettoSteuer, positionVon } from "./-beleg-privatanteil.ts";

type Satzbetrag = NettoSteuer & { taxRate: BasisPoints };

/*
 * Steuer der Privatentnahmen, wenn die Steuer laut Beleg von der gerechneten abweicht (docs/adr/privatanteil-rundung.md).
 *
 * Eine Entnahme ohne Verweis (eigene Position) trägt gespeichert ihren Teil der Steuer des Satzes. Er geht beim nächsten
 * Speichern mit, solange der Satz bleibt, sonst verteilt der Server neu. „Davon privat“ ist ein Anteil an der Steuer seiner
 * Position (B2). Laut Beleg ist das der Teil, den die ganze Position beim Speichern bekäme. Bliebe die Steuer in einem der
 * beiden Fälle stehen, ginge der ganze Unterschied an den Betrieb, als Vorsteuer auf den privaten Teil.
 */

/** Wie gespeichert gilt die Steuer einer Zeile, wenn Netto und Steuer ihres ganzen Satzes bleiben */
const satzBleibt = ({ imSatz, taxRate }: PositionState, saetze: readonly Satzbetrag[]) =>
  imSatz !== undefined && saetze.some((s) => s.taxRate === taxRate && s.net === imSatz.net && s.tax === imSatz.tax);

/** Die Positionen, wie Haben sie speichert: ohne überholte Steuer; `saetze` sind die Beträge je Satz in Belegwährung */
export function mitGeltenderSteuer(positionen: readonly PositionState[], saetze: readonly Satzbetrag[], basis: Basis): readonly PositionState[] {
  const abweichend = abweichendeSaetze(positionen, saetze, basis);
  const frei = positionen.map((p) => {
    // Ändert sich nur eine andere Position, bleibt so das gespeicherte Brutto der Entnahme
    const wieImFeld = () => !abweichend.some((s) => s.taxRate === p.taxRate) && nettoSteuer(p, basis)?.tax === p.tax;
    return p.tax === null || satzBleibt(p, saetze) || wieImFeld() ? p : { ...p, tax: null };
  });
  const verteilt = mitSteuerLautBeleg(frei, saetze, basis);
  return verteilt.map((p) => {
    const position = p.fest || p.privatBetrag !== null ? positionVon(verteilt, p) : undefined;
    const steuer = position && nettoSteuer(position, basis)?.tax;
    if (!position || steuer === undefined || steuer === p.festVon || satzBleibt(p, saetze)) return p;
    // Auch ein bisher abgelehnter Betrag (ohne `fest`) kann mit der Steuer laut Beleg gelten
    return p.privatBetrag === null ? { ...p, fest: null } : { ...p, ...festAusBetrag(position, p.privatBetrag, basis) };
  });
}

/** Sätze, deren Steuer laut Beleg nicht die ist, die Haben aus den Positionen rechnet */
function abweichendeSaetze(positionen: readonly PositionState[], saetze: readonly Satzbetrag[], basis: Basis): Satzbetrag[] {
  const gerechnet = saetzeDerPositionen(positionen, {}, basis) ?? [];
  return saetze.filter((s) => gerechnet.find((g) => g.taxRate === s.taxRate)?.tax !== s.tax);
}

/**
 * Jede Position eines abweichenden Satzes mit dem Teil der Steuer laut Beleg, den der Server der ganzen Position gäbe. Nach
 * dem Öffnen kann die Steuer laut Beleg schon im Brutto einer Position stecken. Dann geht die Summe auf, der Server verteilt
 * einen geänderten Satz aber trotzdem nach Netto (`rundungscent` in speicherzeilen).
 */
export function mitSteuerLautBeleg(positionen: readonly PositionState[], saetze: readonly Satzbetrag[], basis: Basis): readonly PositionState[] {
  const imBrutto = (p: PositionState) => Math.abs((nettoSteuer(p, basis)?.tax ?? 0) - taxOf(p.net ?? 0, p.taxRate)) > 1;
  const geaendert = (p: PositionState) => !satzBleibt(p, saetze) || (p.parentKey !== null && !p.fest);
  const nachNetto = positionen.filter((p) => p.category !== PRIVATENTNAHME && imBrutto(p) && positionen.some((q) => q.taxRate === p.taxRate && geaendert(q)));
  const verschieden = abweichendeSaetze(positionen, saetze, basis);
  const abweichend = saetze.filter((s) => verschieden.includes(s) || nachNetto.some((p) => p.taxRate === s.taxRate));
  const ganze = positionen.filter((p) => p.parentKey === null && abweichend.some((s) => s.taxRate === p.taxRate));
  const zeilen = speicherzeilen(ganze, basis, new Map());
  const steuern = new Map(steuerDerBelegpositionen(zeilen, abweichend).map((tax, i) => [zeilen[i]!.key, tax]));
  return positionen.map((p) => (steuern.has(p.key) ? { ...p, lautBeleg: steuern.get(p.key)! } : p));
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
