import { formatEuro, type Cents } from "./money.ts";
import { jahrespauschaleArbeitszimmer } from "./pauschalen.ts";
import { MONTHS } from "./period.ts";

/**
 * Gegenüberstellung von tatsächlichen Kosten und Jahrespauschale für das häusliche Arbeitszimmer (#2934):
 * Wer vor der Wahl steht — 1.260 € Pauschale oder der betriebliche Anteil der Miete —, sieht hier beide Zahlen.
 *
 * Der Beleganteil kommt von außen, weil nur der Aufrufer weiß, wie viel der Buchungen auf dem Arbeitszimmer Belege
 * sind; `figures.arbeitszimmer` trägt die gebuchte Pauschale mit. Im Teiljahr gibt es bewusst keine Differenz: Belege
 * aus Monaten ohne Mittelpunkt sind nur zeitanteilig abziehbar (BMF v. 15.8.2023, Rn. 21), und eine Monatszuordnung
 * der Belege braucht das Belegdatum je Position.
 */
export type ArbeitszimmerVergleich =
  | { art: "ganzjahr"; pauschale: Cents; belege: Cents; differenz: Cents; satz: string }
  | { art: "teiljahr"; pauschale: Cents; belege: Cents; monateOhneMittelpunkt: number[]; satz: string }
  | { art: "ohneMittelpunkt"; belege: Cents; satz: string }
  | { art: "keinWahlrecht"; pauschale: Cents; belege: Cents; satz: string };

export interface ArbeitszimmerVergleichEingabe {
  jahr: number;
  /** Summe der Belege auf der Kategorie Arbeitszimmer, ohne die Jahrespauschale */
  beleganteil: Cents;
  /**
   * Monate 1 bis 12 mit Mittelpunkt der gesamten betrieblichen Tätigkeit. `null` heißt: keine Jahrespauschale
   * gebucht — dann gilt die gesetzliche Ganzjahresannahme. Eine leere Liste heißt dagegen: Pauschale gebucht, aber
   * kein Monat mit Mittelpunkt; eine solche Buchung gibt es nicht (`prepareArbeitszimmer` wirft bei Betrag 0),
   * deshalb ist die Unterscheidung im Payload eindeutig.
   */
  monateMitMittelpunkt: readonly number[] | null;
}

const GANZES_JAHR = Array.from({ length: 12 }, (_, i) => i + 1);
const PAUSCHALE_GANZJAHR = jahrespauschaleArbeitszimmer(2024, GANZES_JAHR);

const monatsListe = (monate: readonly number[]): string => monate.map((monat) => MONTHS[monat - 1] ?? String(monat)).join(", ");

/** Welcher der beiden Beträge vorn liegt, in einem Satz; eine Erstattung wird als solche benannt */
function lageSatz(belege: Cents, pauschale: Cents): string {
  const differenz = belege - pauschale;
  if (belege < 0)
    return `Aus den Belegen ergibt sich eine Erstattung von ${formatEuro(-belege)}; die Differenz zur Pauschale beträgt ${formatEuro(differenz)}.`;
  if (differenz > 0) return `Die Belege sind um ${formatEuro(differenz)} höher als die Pauschale.`;
  if (differenz < 0) return `Die Pauschale ist um ${formatEuro(-differenz)} höher als die Belege.`;
  return "Belege und Pauschale sind gleich hoch.";
}

/** Vergleich für ein Jahr, in dem es die Pauschale schon gibt (ab 2023) */
function ab2023(jahr: number, beleganteil: Cents, monateMitMittelpunkt: readonly number[] | null): ArbeitszimmerVergleich {
  const belege = beleganteil;
  if (monateMitMittelpunkt === null) {
    const pauschale = PAUSCHALE_GANZJAHR;
    return {
      art: "ganzjahr",
      pauschale,
      belege,
      differenz: belege - pauschale,
      satz: `Für ${jahr} ist keine Jahrespauschale gebucht. Hier stehen die Belege von ${formatEuro(belege)} der gesetzlichen Pauschale von ${formatEuro(pauschale)} gegenüber; die gilt für zwölf Monate mit Mittelpunkt der gesamten betrieblichen Tätigkeit (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 1 EStG). Ob das Arbeitszimmer das ganze Jahr Mittelpunkt war, kann Haben nicht prüfen. ${lageSatz(belege, pauschale)}`,
    };
  }
  const monate = [...new Set(monateMitMittelpunkt)].filter((monat) => Number.isInteger(monat) && monat >= 1 && monat <= 12).sort((a, b) => a - b);
  if (monate.length === 0) {
    return {
      art: "ohneMittelpunkt",
      belege,
      satz: `Für ${jahr} ist die Jahrespauschale gebucht, aber für keinen Monat ein Mittelpunkt der gesamten betrieblichen Tätigkeit angegeben. Dann ist weder die Pauschale noch der Aufwand abziehbar (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 1 EStG); die Belege von ${formatEuro(belege)} bleiben außer Ansatz.`,
    };
  }
  const pauschale = jahrespauschaleArbeitszimmer(jahr, monate);
  const monateOhneMittelpunkt = GANZES_JAHR.filter((monat) => !monate.includes(monat));
  if (monateOhneMittelpunkt.length === 0) {
    return {
      art: "ganzjahr",
      pauschale,
      belege,
      differenz: belege - pauschale,
      satz: `Die Jahrespauschale von ${formatEuro(pauschale)} ist für alle zwölf Monate gebucht; ihr stehen ${formatEuro(belege)} aus Belegen gegenüber. ${lageSatz(belege, pauschale)}`,
    };
  }
  return {
    art: "teiljahr",
    pauschale,
    belege,
    monateOhneMittelpunkt,
    satz: `Die Jahrespauschale ist um 105 € je vollem Kalendermonat ohne Mittelpunkt gekürzt (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 4 EStG): ${formatEuro(pauschale)} statt ${formatEuro(PAUSCHALE_GANZJAHR)}, weil in ${monatsListe(monateOhneMittelpunkt)} kein Mittelpunkt lag. Belege (${formatEuro(belege)}) und Pauschale stehen hier ohne Differenz nebeneinander: Aufwendungen aus Monaten ohne Mittelpunkt sind nur zeitanteilig abziehbar (BMF v. 15.8.2023, Rn. 21).`,
  };
}

/** Vergleich für ein Jahr vor 2023: Die Pauschale gab es nicht, abziehbar waren die Aufwendungen bis 1.250 € */
function vor2023(jahr: number, beleganteil: Cents): ArbeitszimmerVergleich {
  return {
    art: "keinWahlrecht",
    pauschale: 0,
    belege: beleganteil,
    satz: `Für ${jahr} gab es die Jahrespauschale für das häusliche Arbeitszimmer noch nicht; sie gilt ab 2023 (§ 4 Abs. 5 Satz 1 Nr. 6b EStG). Bis 2022 waren die Aufwendungen stattdessen bis 1.250 € abziehbar, wenn kein anderer Arbeitsplatz zur Verfügung stand; die Belege von ${formatEuro(beleganteil)} bleiben deshalb als Aufwand stehen.`,
  };
}

export function arbeitszimmerVergleich({ jahr, beleganteil, monateMitMittelpunkt }: ArbeitszimmerVergleichEingabe): ArbeitszimmerVergleich {
  return jahr < 2023 ? vor2023(jahr, beleganteil) : ab2023(jahr, beleganteil, monateMitMittelpunkt);
}
