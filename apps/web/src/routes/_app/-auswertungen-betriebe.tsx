import type { getBetriebeBericht } from "../../server/functions/reports.ts";
import { Kost1Ansicht, type Kost1Texte } from "./-auswertungen-kost1.tsx";

type Bericht = NonNullable<Awaited<ReturnType<typeof getBetriebeBericht>>>;

const TEXTE: Kost1Texte = {
  titel: "Betriebe",
  gruppe: "Betrieb",
  ueberschrift: "Ertrag und Aufwand je Betrieb",
  erklaerung:
    "Nach Buchungsdatum, aus der KOST1-Kennung jeder Buchungszeile; das ist nicht der Gewinn der EÜR nach Zufluss. Zeilen ohne KOST1 stehen getrennt und gehören zum Betrieb für Buchungen ohne KOST1. Alle Zeilen zusammen ergeben das Gesamtergebnis.",
  gesamt: "Gesamtergebnis",
  buchungenLabel: "Seiten der Betriebsbuchungen",
};

/**
 * Umschalter „Ergebnis | Umsatzsteuer“ des Berichts je Betrieb (#484). Wie `StandSchalter` zwei Links mit aria-current statt Knöpfe,
 * weil er die Adresse wechselt; absichtlich zwei <a>, damit der Router nicht beide als aktiv markiert, wenn die Suche der einen in der
 * anderen enthalten ist. Der Zeitraum geht mit: ein Monat des Ergebnisses als Monat der Umsatzsteuer und umgekehrt.
 */
export function BetriebeSchalter({ ansicht, jahr, zeitraum }: { ansicht: "ergebnis" | "umsatzsteuer"; jahr: number; zeitraum?: number | undefined }) {
  const monat = zeitraum !== undefined && zeitraum <= 12 ? zeitraum : undefined;
  const ergebnis = `/auswertungen?jahr=${jahr}&betriebe=ja${monat ? `&monat=${monat}` : ""}`;
  const umsatzsteuer = `/auswertungen?jahr=${jahr}&betriebe=ja&betriebeAnsicht=umsatzsteuer${zeitraum ? `&ustZeitraum=${zeitraum}` : ""}`;
  return (
    <div className="segmented" role="group" aria-label="Ansicht der Betriebe">
      <a href={ergebnis} className="btn" aria-current={ansicht === "ergebnis" ? "page" : undefined}>
        Ergebnis
      </a>
      <a href={umsatzsteuer} className="btn" aria-current={ansicht === "umsatzsteuer" ? "page" : undefined}>
        Umsatzsteuer
      </a>
    </div>
  );
}

/** Bericht je Betrieb (#484): Ertrag, Aufwand und Ergebnis je Betrieb und gesamt, mit Durchstieg zu den Buchungszeilen */
export function BetriebeAnsicht({ data, jahr, monat, betrieb, seite }: { data: Bericht; jahr: number; monat?: number; betrieb?: string; seite: number }) {
  return (
    <Kost1Ansicht<string>
      data={data}
      texte={TEXTE}
      jahr={jahr}
      monat={monat}
      gruppe={betrieb}
      seite={seite}
      schalter={<BetriebeSchalter ansicht="ergebnis" jahr={jahr} zeitraum={monat} />}
      suche={({ gruppe, ...angaben }) => ({ betriebe: "ja", betrieb: gruppe, ...angaben })}
    />
  );
}
