import {
  amountError,
  type Beschaeftigungsart,
  type Cents,
  externeAbrechnungProbleme,
  type ExternerBezug,
  formatDecimal,
  parseEuro,
  SACHBEZUG_UEBER_BRUTTO,
  SACHBEZUG_UEBER_NETTO,
} from "@haben/core";

/*
 * Prüfung des Formulars „Externe Abrechnung buchen“ (#2159), mit denselben Grenzen wie externeAbrechnungSchema auf dem
 * Server: Beträge in Cent, leer ist 0, Brutto und Auszahlung Pflicht; dazu derselbe Abgleich wie beim Buchen
 * (externeAbrechnungProbleme), damit die Meldung an der Auszahlung steht statt erst nach dem Absenden.
 */

export type BetragsFeld =
  | "brutto"
  | "sachbezugKfz"
  | "fahrtkostenzuschuss"
  | "lohnsteuer"
  | "soli"
  | "kirchensteuer"
  | "svArbeitnehmer"
  | "svArbeitgeber"
  | "pauschsteuer"
  | "auszahlung";

/** Abschnitt der Hilfe zu Dienstwagen und Fahrtkostenzuschuss (docs/lohn.md) */
export const SACHBEZUG_DOKU = "https://haben.app/lohn.html#dienstwagen-und-fahrtkostenzuschuss";

export const BETRAGS_FELDER: Record<BetragsFeld, { label: string; hint?: string; doku?: { href: string; text: string } }> = {
  brutto: { label: "Brutto", hint: "Gesamtbrutto, mit Sachbezügen und steuerfreien Zuschüssen" },
  // #3052: Teile des Bruttos auf eigenen Konten
  sachbezugKfz: {
    label: "Davon Sachbezug Dienstwagen",
    // Elektro- und Hybridautos: volle Bemessung in der Umsatzsteuer (BMF-Schreiben vom 7. Februar 2022), Haben rechnet zu wenig
    hint: "Haben rechnet daraus die Umsatzsteuer; bei Elektro- und Hybridautos ist sie höher",
    doku: { href: SACHBEZUG_DOKU, text: "Dienstwagen" },
  },
  fahrtkostenzuschuss: { label: "Davon steuerfreier Fahrtkostenzuschuss", hint: "Etwa für ein Jobticket, § 3 Nr. 15 EStG" },
  lohnsteuer: { label: "Lohnsteuer" },
  soli: { label: "Solidaritätszuschlag" },
  kirchensteuer: { label: "Kirchensteuer" },
  svArbeitnehmer: { label: "Sozialversicherung, Anteil des Beschäftigten" },
  svArbeitgeber: {
    label: "Sozialversicherung, Aufwand des Arbeitgebers",
    hint: "Arbeitgeberanteile mit Umlagen, wie im Beitragsnachweis; im Minijob mit Pauschsteuer",
  },
  pauschsteuer: { label: "Pauschsteuer", hint: "Die 2 % an die Minijob-Zentrale; im Aufwand des Arbeitgebers enthalten" },
  auszahlung: { label: "Auszahlung", hint: "Was der Beschäftigte überwiesen bekommt" },
};

const HOECHSTBETRAG = 10_000_000_00;
const PFLICHT: readonly BetragsFeld[] = ["brutto", "auszahlung"];

/**
 * Felder der Beschäftigungsart: ohne Sozialversicherung beim Gesellschafter-Geschäftsführer, Pauschsteuer nur im Minijob.
 * Sachbezug und Zuschuss direkt unter dem Brutto, zu dem sie gehören.
 */
export function felderFuer(art: Beschaeftigungsart): BetragsFeld[] {
  const sv: BetragsFeld[] = art === "ggf" ? [] : ["svArbeitnehmer", "svArbeitgeber"];
  return [
    "brutto",
    "sachbezugKfz",
    "fahrtkostenzuschuss",
    "lohnsteuer",
    "soli",
    "kirchensteuer",
    ...sv,
    ...(art === "minijob" ? (["pauschsteuer"] as const) : []),
    "auszahlung",
  ];
}

export interface ExterneEingabe {
  monat: string;
  bezug: ExternerBezug;
  betraege: Partial<Record<BetragsFeld, string>>;
  notiz: string;
  datei: boolean;
}

export type Fehler = Record<BetragsFeld | "monat" | "datei", string | null>;

export interface ExterneWerte {
  monat: string;
  bezug: ExternerBezug;
  notiz: string;
  betraege: Record<BetragsFeld, Cents>;
}

function betragLesen(feld: BetragsFeld, text: string): { wert: Cents; fehler: string | null } {
  const pflicht = PFLICHT.includes(feld);
  if (text.trim() === "") return { wert: 0, fehler: pflicht ? `${BETRAGS_FELDER[feld].label} fehlt.` : null };
  const cents = parseEuro(text);
  const optional = { optional: !pflicht };
  if (cents === null) return { wert: 0, fehler: amountError("den Betrag", undefined, optional) };
  if (cents < 0 || cents > HOECHSTBETRAG)
    return { wert: 0, fehler: amountError(`einen Betrag von 0 bis ${formatDecimal(HOECHSTBETRAG)}`, undefined, optional) };
  return { wert: cents, fehler: null };
}

/** Fehler je Feld und die Werte für den Server; Felder, die die Beschäftigungsart nicht hat, sind 0 */
export function pruefeExterne(art: Beschaeftigungsart, e: ExterneEingabe): { fehler: Fehler; werte: ExterneWerte } {
  const sichtbar = felderFuer(art);
  const gelesen = Object.fromEntries(
    (Object.keys(BETRAGS_FELDER) as BetragsFeld[]).map((f) => [f, sichtbar.includes(f) ? betragLesen(f, e.betraege[f] ?? "") : { wert: 0, fehler: null }]),
  ) as Record<BetragsFeld, { wert: Cents; fehler: string | null }>;
  const betraege = Object.fromEntries(Object.entries(gelesen).map(([f, g]) => [f, g.wert])) as Record<BetragsFeld, Cents>;
  const feldFehler = Object.fromEntries(Object.entries(gelesen).map(([f, g]) => [f, g.fehler])) as Record<BetragsFeld, string | null>;
  // Der Abgleich erst, wenn jedes Feld lesbar ist; seine Meldung steht an der Auszahlung. Die zu hohe Pauschsteuer steht
  // an ihrem Feld; für den Abgleich zählt sie nicht (das Netto hängt nicht an ihr), sonst stünde ihre Meldung doppelt.
  const lesbar = Object.values(feldFehler).every((f) => f === null);
  const pauschsteuer = Math.min(betraege.pauschsteuer, betraege.svArbeitgeber);
  const abgleich = lesbar ? (externeAbrechnungProbleme({ art, ...betraege, pauschsteuer })[0] ?? null) : null;
  if (betraege.pauschsteuer > betraege.svArbeitgeber && feldFehler.pauschsteuer === null) {
    feldFehler.pauschsteuer = "Die Pauschsteuer ist Teil des Aufwands des Arbeitgebers und kann nicht höher sein.";
  }
  // Was am Sachbezug oder Zuschuss liegt, steht an deren Feld; der Rest des Abgleichs an der Auszahlung
  const amSachbezug = abgleich === SACHBEZUG_UEBER_BRUTTO || abgleich === SACHBEZUG_UEBER_NETTO;
  if (amSachbezug) feldFehler[betraege.sachbezugKfz > 0 ? "sachbezugKfz" : "fahrtkostenzuschuss"] = abgleich;
  return {
    fehler: {
      ...feldFehler,
      auszahlung: feldFehler.auszahlung ?? (amSachbezug ? null : abgleich),
      monat: e.monat === "" ? "Wähle den Monat der Abrechnung." : null,
      datei: e.datei ? null : "Wähle die Abrechnung als PDF oder Bild.",
    },
    werte: { monat: e.monat, bezug: e.bezug, notiz: e.notiz.trim(), betraege },
  };
}
