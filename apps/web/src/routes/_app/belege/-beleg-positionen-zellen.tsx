import { formatDecimal, formatEuro, PRIVATENTNAHME } from "@haben/core";
import type { ReactNode } from "react";
import { kostenstellenEintraege } from "../../../components/KostenstelleWahl.tsx";
import { Select } from "../../../components/Select.tsx";
import { istAnteil, type PositionState } from "./-beleg-positionen.ts";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

// Teile der Positionstabelle (#1975): Nummern, Feldnamen der schmalen Karte, Kopf des Betrags und die Zelle Kostenstelle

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

/** Sichtbarer Feldname einer Zelle, sobald die Zeile umbricht; der zugängliche Name steht am Feld selbst */
export const ZellenName = ({ children }: { children: ReactNode }) => (
  <span className="zellen-name" aria-hidden="true">
    {children}
  </span>
);

/** Betrag mit Währung, etwa der betriebliche Rest; im Betragsfeld steht er wie die Positionen ohne Zeichen */
export const mitWaehrung = (f: DocumentFormState, cents: number) => (f.foreign ? `${formatDecimal(cents)}\u00a0${f.currencyCode}` : formatEuro(cents));

/** Kopf der Spalte Betrag: brutto oder netto, bei Fremdwährung mit dem Code */
export const betragKopf = (f: DocumentFormState) =>
  `${f.reverseCharge || f.basis === "netto" ? "Netto" : "Brutto"}${f.foreign ? `\u00a0${f.currencyCode}` : ""}`;

/** Spalte Kostenstelle (#313): eine Auswahl, sobald die Position eine Kategorie mit Aufwand hat, sonst eine leere Zelle */
export function KostenstelleZelle({ f, data, p, nummer }: { f: DocumentFormState; data: Detail; p: PositionState; nummer: number }) {
  if (p.category === "" || ohneKostenstelle(p.category)) return <div className="position-kost leer" />;
  return (
    <div className="position-kost">
      <ZellenName>Kostenstelle</ZellenName>
      <Select
        label={`Kostenstelle Position ${nummer}`}
        value={p.kost1Id}
        options={kostenstellenEintraege(data.kostenstellen, p.kost1Id)}
        disabled={f.readOnly}
        onChange={(kost1Id) => f.updatePosition(p.key, { kost1Id })}
      />
    </div>
  );
}
