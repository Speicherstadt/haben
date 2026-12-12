import type { Cents } from "./money.ts";

/*
 * Jahresaufstellung des häuslichen Arbeitszimmers (#2934, docs/pauschalen.md): ein Blatt für den Steuerberater, das zeigt,
 * wie sich die Aufwendungen zusammensetzen. Es rechnet nichts nach — die Beträge kommen je Buchungszeile aus dem Journal,
 * die Fläche aus `document_splits.allocation` der Entnahme (docs/adr/positionen-allocation.md). Pauschale und tatsächliche
 * Kosten stehen „anstelle“ voneinander (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG), das Wahlrecht gilt fürs Jahr (BMF v.
 * 15.8.2023, BStBl I S. 1551, Rn. 1). Deshalb zwei getrennte Blöcke und keine Gesamtsumme über beide Wege: Diese Rückgabe
 * hat kein Feld, das sie addiert, und die Vorlage setzt nur, was hier steht.
 */

/**
 * Fläche einer Kostenzeile: Arbeitszimmer und ganze Wohnung in Quadratmetern (gespeichert in Tausendsteln, hier in qm),
 * `prozent` ist der betriebliche Anteil in Hundertsteln Prozent (1837 = 18,37 %, aufgerundet wie `flaechenSatz`).
 */
export interface AufstellungFlaeche {
  arbeitszimmer: number;
  wohnung: number;
  prozent: number;
}

/** Eine Zeile des Blattes: ein Betrag, wie er gebucht ist, mit dem Beleg und der Fläche, aus der er entstand */
export interface AufstellungKostenzeile {
  bezeichnung: string;
  beleg: string | null;
  /** Buchungsdatum im Journal (YYYY-MM-DD); danach richtet sich der Zeitraum */
  datum: string;
  netto: Cents;
  /** Umsatzsteuer des Belegs für diese Position; nicht der nach § 15 Abs. 4 UStG abziehbare Teil */
  steuer: Cents;
  /** Anteil, der in der Anlage EÜR steht (E6003101); negativ bei einem Storno */
  betrieblich: Cents;
  /** Anteil, der als Entnahme gebucht ist; ohne Fläche und ohne Entnahme 0 */
  privat: Cents;
  konto: string;
  /** Kennzahl der Anlage EÜR, heute immer E6003101 */
  zeile: string;
  flaeche: AufstellungFlaeche | null;
}

/** Ein Zeitraum mit Mittelpunkt der gesamten betrieblichen Tätigkeit, abgeleitet aus `details.monate` der Pauschale */
export interface AufstellungZeitraum {
  von: number;
  bis: number;
  monate: number[];
}

/** Die gebuchte Jahrespauschale des Jahres nach Storno; `null`, wenn keine gebucht ist */
export interface AufstellungPauschale {
  betrag: Cents;
  monate: number[];
}

export interface AufstellungEingabe {
  jahr: number;
  /** Leer, wenn keine Pauschale gebucht ist: dann zeigt das Blatt genau einen Zeitraum „Jahr“ */
  zeitraeume: readonly AufstellungZeitraum[];
  kosten: readonly AufstellungKostenzeile[];
  pauschale: AufstellungPauschale | null;
}

/** Ein Block: die Kosten eines Zeitraums mit ihren Summen. Die Pauschale ist kein solcher Block. */
export interface AufstellungBlock {
  titel: string;
  zeilen: AufstellungKostenzeile[];
  summeBetrieblich: Cents;
  summePrivat: Cents;
}

export interface ArbeitszimmerAufstellung {
  kopf: { jahr: number; titel: string };
  zeitraeume: AufstellungBlock[];
  pauschale: (AufstellungPauschale & { satz: string }) | null;
  hinweise: string[];
}

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Satz aus § 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG; er nennt den Betrag, nicht den gebuchten */
const PAUSCHALE_SATZ =
  "Die Jahrespauschale beträgt 1.260 € im Jahr und ermäßigt sich um 105 € für jeden vollen Kalendermonat, in dem das Arbeitszimmer nicht der Mittelpunkt der gesamten betrieblichen Tätigkeit war (§ 4 Abs. 5 Satz 1 Nr. 6b Sätze 3 und 4 EStG).";

/** Zeitraum in Worten: „Januar bis Juni“, bei einem Monat nur „Mai“ */
export function zeitraumText({ von, bis }: Pick<AufstellungZeitraum, "von" | "bis">): string {
  return von === bis ? MONATE[von - 1]! : `${MONATE[von - 1]} bis ${MONATE[bis - 1]}`;
}

/**
 * Die Zeiträume eines Jahres aus den Monaten mit Mittelpunkt: aufeinanderfolgende Monate bilden einen Zeitraum. Ohne
 * Monate kommt nichts zurück; der Aufrufer entscheidet, dass dann ein Zeitraum „Jahr“ gilt (Monate ohne Handeingabe).
 */
export function zeitraeumeAusMonaten(monate: readonly number[]): AufstellungZeitraum[] {
  const sortiert = [...new Set(monate.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b);
  const zeitraeume: AufstellungZeitraum[] = [];
  for (const monat of sortiert) {
    const letzter = zeitraeume.at(-1);
    if (letzter && monat === letzter.bis + 1) {
      letzter.bis = monat;
      letzter.monate.push(monat);
    } else zeitraeume.push({ von: monat, bis: monat, monate: [monat] });
  }
  return zeitraeume;
}

/** Jahr eines Buchungsdatums (YYYY-MM-DD); eine Zeile aus einem anderen Jahr gehört nicht in die Zeiträume dieses Jahres */
const jahrVon = (datum: string): number => Number(datum.slice(0, 4));

/** Monat eines Buchungsdatums, 1 bis 12; ein unlesbares Datum zählt als 0 (kein Zeitraum) */
const monatVon = (datum: string): number => {
  const monat = Number(datum.slice(5, 7));
  return Number.isInteger(monat) && monat >= 1 && monat <= 12 ? monat : 0;
};

const block = (titel: string, zeilen: readonly AufstellungKostenzeile[]): AufstellungBlock => ({
  titel,
  // Stabil nach Datum: gleiche Tage behalten die Reihenfolge, in der sie gebucht sind
  zeilen: [...zeilen].sort((a, b) => a.datum.localeCompare(b.datum)),
  summeBetrieblich: zeilen.reduce((summe, z) => summe + z.betrieblich, 0),
  summePrivat: zeilen.reduce((summe, z) => summe + z.privat, 0),
});

/** Die Kosten eines Zeitraums, und was in keinen fällt: Ein Monat ohne Mittelpunkt gehört nicht in denselben Zeitraum */
function verteilen(kosten: readonly AufstellungKostenzeile[], zeitraeume: readonly AufstellungZeitraum[]) {
  const jeZeitraum = new Map<AufstellungZeitraum, AufstellungKostenzeile[]>(zeitraeume.map((z) => [z, []]));
  const uebrig: AufstellungKostenzeile[] = [];
  for (const zeile of kosten) {
    const monat = monatVon(zeile.datum);
    const zeitraum = zeitraeume.find((z) => monat >= z.von && monat <= z.bis);
    if (zeitraum) jeZeitraum.get(zeitraum)!.push(zeile);
    else uebrig.push(zeile);
  }
  return { jeZeitraum, uebrig };
}

/** Die Kosten eines Jahres als Aufstellung: zwei getrennte Wege, je Zeitraum ein Block, nie eine Gesamtsumme */
export function arbeitszimmerAufstellung({ jahr, zeitraeume, kosten, pauschale }: AufstellungEingabe): ArbeitszimmerAufstellung {
  const hinweise: string[] = [
    // Der Satz, der die beiden Wege trennt: Er steht vor den Blöcken, nicht als Summe darunter
    `Jahrespauschale und tatsächliche Kosten stehen anstelle voneinander (§ 4 Abs. 5 Satz 1 Nr. 6b Satz 3 EStG), das Wahlrecht gilt für das Jahr (BMF v. 15.8.2023, Rn. 1). In die Zeile E6003101 gehört nur eines von beidem; dieses Blatt zeigt beide getrennt und addiert sie nicht.`,
    "Ein Anteil, der als Miete für Geschäftsräume gebucht ist, steht in der Zeile E6003201 und deshalb nicht auf diesem Blatt: Hier stehen nur Aufwendungen der Kategorie Häusliches Arbeitszimmer.",
    "Die Aufzeichnungen über die Nutzung des Arbeitszimmers nach § 4 Abs. 7 EStG führt der Betrieb; dieses Blatt ist eine Auswertung der gebuchten Beträge.",
  ];

  const ohneZeitraeume = zeitraeume.length === 0;
  if (ohneZeitraeume)
    hinweise.push(
      `Für ${jahr} sind keine Monate mit Mittelpunkt gebucht${jahr >= 2023 ? "" : " (die Jahrespauschale gibt es erst ab 2023)"}. Das Blatt zeigt deshalb das ganze Jahr als einen Zeitraum.`,
    );

  // Eine Zeile, deren Buchungsdatum nicht im Jahr des Blattes liegt, gehört nicht in dessen Zeiträume: Sie stünde sonst als
  // Januar-Aufwand des Vorjahres auf dem Blatt (#3000). Sie verschwindet aber auch nicht, sondern bekommt einen eigenen
  // Block, wie eine Zeile aus einem Monat ohne Mittelpunkt — sonst merkt niemand, dass der Beleg im falschen Jahr liegt.
  const imJahr = kosten.filter((z) => jahrVon(z.datum) === jahr);
  const ausserhalb = kosten.filter((z) => jahrVon(z.datum) !== jahr);

  const { jeZeitraum, uebrig } = ohneZeitraeume
    ? { jeZeitraum: new Map<AufstellungZeitraum, AufstellungKostenzeile[]>(), uebrig: [...imJahr] }
    : verteilen(imJahr, zeitraeume);

  const bloecke = ohneZeitraeume
    ? [block("Jahr", uebrig)]
    : [...jeZeitraum.entries()].sort(([a], [b]) => a.von - b.von).map(([zeitraum, zeilen]) => block(zeitraumText(zeitraum), zeilen));

  // Was in keinen Zeitraum fällt, bekommt einen eigenen Block: Eine gebuchte Zeile verschwindet nicht, nur weil in ihrem
  // Monat kein Mittelpunkt gebucht ist (BMF v. 15.8.2023, Rn. 21: Nutzungsänderung im Jahr).
  if (uebrig.length > 0 && !ohneZeitraeume) {
    for (const zeitraum of zeitraeumeAusMonaten(uebrig.map((z) => monatVon(z.datum)))) {
      const zeilen = uebrig.filter((z) => monatVon(z.datum) >= zeitraum.von && monatVon(z.datum) <= zeitraum.bis);
      bloecke.push(block(zeitraumText(zeitraum), zeilen));
    }
    const monate = [...new Set(uebrig.map((z) => zeitraumText({ von: monatVon(z.datum), bis: monatVon(z.datum) })))];
    hinweise.push(
      `Aufwendungen aus ${monate.join(", ")} stehen in einem eigenen Block: Für diese Monate ist kein Mittelpunkt gebucht, sie gehören nicht in denselben Zeitraum (BMF v. 15.8.2023, Rn. 21).`,
    );
  }

  if (ausserhalb.length > 0) {
    bloecke.push(block(`Außerhalb des Jahres ${jahr}`, ausserhalb));
    const jahre = [...new Set(ausserhalb.map((z) => jahrVon(z.datum)))].sort((a, b) => a - b);
    hinweise.push(
      `Aufwendungen mit Buchungsdatum in ${jahre.join(", ")} stehen in einem eigenen Block: Sie liegen außerhalb des Jahres ${jahr} und gehören nicht in dessen Zeiträume. ` +
        "In die Zeile E6003101 gehören nur Aufwendungen des Jahres; Buchungsdatum und Jahr prüfen.",
    );
  }

  // Eine Pauschale über 0,00 € ist keine: Sie stünde als Zeile über null Euro mit dem vollen Gesetzestext auf dem Blatt und
  // sähe wie eine Aufwendung aus (#3000). Gebucht ist dann nichts, der Block entfällt, und der Hinweis sagt es.
  const gebuchtePauschale = pauschale && pauschale.betrag > 0 ? pauschale : null;
  if (pauschale !== null && gebuchtePauschale === null)
    hinweise.push(
      `Für ${jahr} ist keine Jahrespauschale über 0,00 € gebucht: Ohne Betrag steht sie nicht auf diesem Blatt, und in die Zeile E6003101 gehören die tatsächlichen Kosten.`,
    );

  if (imJahr.length === 0)
    hinweise.push(
      "Für das Arbeitszimmer sind in diesem Jahr keine Aufwendungen gebucht. Steht der Anteil noch in der Zeile der Miete, gehört er nicht hierher.",
    );

  return {
    kopf: { jahr, titel: `Jahresaufstellung häusliches Arbeitszimmer ${jahr}` },
    zeitraeume: bloecke,
    pauschale: gebuchtePauschale ? { ...gebuchtePauschale, satz: PAUSCHALE_SATZ } : null,
    hinweise,
  };
}
