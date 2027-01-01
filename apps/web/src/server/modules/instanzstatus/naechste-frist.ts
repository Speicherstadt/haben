import type { Frist } from "../finanzamt/index.ts";

export interface NaechsteFrist {
  name: string;
  /** JJJJ-MM-TT */
  tag: string;
}

/** Der Titel besteht bei diesen Arten nur aus der Abgabe und ihrem Zeitraum */
const titel = (frist: Frist) => frist.titel;

/**
 * Wie eine Frist außerhalb der Instanz heißt (#4220). Ein fester Name, wo der Titel einen Dateinamen, eine Bank oder eine
 * Person nennen kann; null, wo sie dort nicht erscheint. Kündigungstage fehlen, weil der Name des Vertrags frei eingegeben ist
 * und sie neben Steuerfristen wie eine aussähen (#4050), wie in den nächsten Fristen für KI-Assistenten.
 */
const NAME: Record<Frist["art"], ((frist: Frist) => string) | null> = {
  ustva: titel,
  zm: titel,
  kapest: titel,
  lsta: titel,
  lstb: titel,
  erklaerung: titel,
  hinterlegung: titel,
  // Steht unter Fristen nur als Hinweis: Haben weiß nicht, ob sie festgesetzt oder schon bezahlt ist
  vorauszahlung: null,
  zertifikat: titel,
  einspruch: () => "Einspruch gegen einen Bescheid",
  sv: () => "Meldung zur Sozialversicherung",
  zugang: () => "Freigabe für den Abruf der Umsätze erneuern",
  vertrag: null,
};

/** Die früheste offene Frist, auch wenn ihr Tag schon vorbei ist; `fristen` wie aus listFristen nach Datum sortiert */
export function naechsteFrist(fristen: readonly Frist[]): NaechsteFrist | null {
  for (const frist of fristen) {
    const name = NAME[frist.art];
    if (name && frist.status === "offen") return { name: name(frist), tag: frist.datum };
  }
  return null;
}
