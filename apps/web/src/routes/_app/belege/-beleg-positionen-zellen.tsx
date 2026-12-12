import { formatDecimal, formatEuro, PRIVATENTNAHME } from "@haben/core";
import type { ReactNode } from "react";
import { kostenstellenEintraege } from "../../../components/KostenstelleWahl.tsx";
import { Select } from "../../../components/Select.tsx";
import { istAnteil, type PositionState } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

// Teile der Positionen (#1975, #355): Nummern, Feldnamen ohne `Field`, Name des Betrags und die Zelle Kostenstelle

/** Einfuhrumsatzsteuer und Entnahme tragen keine Kostenstelle (wie DocumentSplits vor #1975) */
export const ohneKostenstelle = (category: string) => category === "einfuhrumsatzsteuer" || category === PRIVATENTNAHME;

/** Sichtbare Nummer je Position: Privatanteile zählen nicht mit, ein Anteil trägt die Nummer seiner Position */
export function positionsNummern(positionen: readonly PositionState[]): Map<number, number> {
  const nummern = new Map<number, number>();
  let n = 0;
  for (const p of positionen) {
    if (!istAnteil(p)) n++;
    nummern.set(p.key, Math.max(n, 1));
  }
  return nummern;
}

/** Ansage nach dem Verschieben in derselben Zählung wie die Namen der Felder (positionsNummern) */
export const verschobenAnsage = (next: PositionState[], moved: PositionState) =>
  `Verschoben, jetzt Position ${positionsNummern(next).get(moved.key)} von ${next.filter((p) => !istAnteil(p)).length}`;

/** Betrag mit Währung, etwa der betriebliche Rest; im Betragsfeld steht er wie die Positionen ohne Zeichen */
export const mitWaehrung = (f: DocumentFormState, cents: number) => (f.foreign ? `${formatDecimal(cents)}\u00a0${f.currencyCode}` : formatEuro(cents));

/**
 * Sichtbarer Name über einem Feld ohne `Field`, gestaltet wie dessen Name: Kostenstelle, „davon privat“ und nach Fläche. Der
 * zugängliche Name steht am Feld selbst, mit der Nummer der Position
 */
export const ZellenName = ({ children }: { children: ReactNode }) => (
  <span className="field-label" aria-hidden="true">
    {children}
  </span>
);

/** Name über dem Betrag einer Position: brutto oder netto; die Währung steht im Feld */
export const betragName = (f: DocumentFormState) => (f.reverseCharge || f.basis === "netto" ? "Netto" : "Brutto");

/** Brutto oder netto mit dem Code einer Fremdwährung, für die Übersicht am Handy, wo kein Feld die Währung zeigt */
export const betragKopf = (f: DocumentFormState) =>
  `${f.reverseCharge || f.basis === "netto" ? "Netto" : "Brutto"}${f.foreign ? `\u00a0${f.currencyCode}` : ""}`;

/**
 * Die vorhandenen DATEV-Felder teilen sich eine Spalte, auch wenn beide belegt sind. Die erste Auswahl steht auf der Höhe
 * der übrigen Felder (#2818), unter dem Namen „Kostenstelle“; „KOST2“ steht zwischen beiden Auswahlen.
 */
export function KostenstelleZelle({ f, data, p, nummer }: { f: DocumentFormState; data: Detail; p: PositionState; nummer: number }) {
  if (p.category === "" || ohneKostenstelle(p.category)) return <div className="position-kost leer" />;
  const kost1 = kostenstellenEintraege(data.kostenstellen, p.kost1Id, "kost1");
  const kost2 = kostenstellenEintraege(data.kostenstellen, p.kost2Id, "kost2");
  const mitKost1 = kost1.length > 1;
  const mitKost2 = kost2.length > 1;
  return (
    <div className="feld-zelle position-kost">
      <ZellenName>Kostenstelle</ZellenName>
      {mitKost1 && (
        <Select
          label={`${mitKost2 ? "KOST1" : "Kostenstelle"} Position ${nummer}`}
          value={p.kost1Id}
          options={kost1}
          disabled={f.readOnly}
          onChange={(kost1Id) => f.updatePosition(p.key, { kost1Id })}
        />
      )}
      {mitKost1 && mitKost2 && (
        <span className="kost2-name" aria-hidden="true">
          KOST2
        </span>
      )}
      {mitKost2 && (
        <Select
          label={`KOST2 Position ${nummer}`}
          value={p.kost2Id}
          options={kost2}
          disabled={f.readOnly}
          onChange={(kost2Id) => f.updatePosition(p.key, { kost2Id })}
        />
      )}
    </div>
  );
}
