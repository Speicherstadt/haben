import { DARLEHEN_KONTEN, DARLEHENSGEBER_KEYS, type Darlehensgeber } from "./darlehen.ts";
import { formatEuro, type Cents } from "./money.ts";
import { datumDeutsch } from "./period.ts";
import type { Kontenrahmen } from "./posting.ts";

/*
 * Bestand eines Darlehens zu einem Datum (#325): Restschuld bei der Übernahme plus Auszahlungen, minus Tilgungen bis zum
 * Ende des Tages. Jede Bewegung zählt am Tag der Buchung im Journal; eine Aufhebung wirkt also ab dem Tag der Aufhebung
 * und lässt frühere Stände stehen. Nur die Grenzen beim Zuordnen und Aufheben rechnen mit dem Tag der Zahlung
 * (bank/darlehen.ts).
 */

/** Auszahlung oder Tilgung an ihrem Tag, Betrag wie auf dem Konto (Auszahlung positiv) */
export interface Darlehensbewegung {
  datum: string;
  betrag: Cents;
}

/** Restschuld bei der Übernahme, gültig nach Tagesabschluss des Stichtags; ein neues Darlehen beginnt mit 0 ohne Stichtag */
export interface Restschuld {
  betrag: Cents;
  stichtag: string | null;
}

const standAm = (anfang: Restschuld, bewegungen: readonly Darlehensbewegung[], tag: string): Cents =>
  bewegungen.reduce((summe, b) => (b.datum <= tag ? summe + b.betrag : summe), anfang.betrag);

/** Bestand am Ende des Tages; null vor dem Stichtag der Übernahme, weil Haben die Zahlungen davor nicht kennt */
export function darlehenBestandAm(anfang: Restschuld, bewegungen: readonly Darlehensbewegung[], tag: string): Cents | null {
  return anfang.stichtag && tag < anfang.stichtag ? null : standAm(anfang, bewegungen, tag);
}

/**
 * Kleinster Bestand vom Ende des Tages `ab` an: So viel darf an diesem Tag höchstens getilgt werden, ohne dass das Darlehen
 * an einem Tag im Minus steht. `tag` ist der Tag des Tiefstands, null, wenn es der heutige Bestand ist.
 */
export function darlehenTiefstand(anfang: Restschuld, bewegungen: readonly Darlehensbewegung[], ab: string): { bestand: Cents; tag: string | null } {
  const tage = [...new Set([ab, ...bewegungen.map((b) => b.datum).filter((datum) => datum > ab)])].sort();
  const staende = tage.map((tag) => ({ tag, bestand: standAm(anfang, bewegungen, tag) }));
  const bestand = Math.min(...staende.map((s) => s.bestand));
  return { bestand, tag: staende.at(-1)!.bestand === bestand ? null : staende.find((s) => s.bestand === bestand)!.tag };
}

/** Darlehen eines Gebers und die Konten dafür, wenn beide nicht zusammenpassen */
export interface DarlehenAbweichung {
  geber: Darlehensgeber;
  konten: string[];
  /** Summe der Darlehen in Haben */
  darlehen: Cents;
  /** Schuld laut Journal, positiv im Haben */
  journal: Cents;
}

/**
 * Darlehen gegen die Salden ihrer Konten samt Eröffnung, je Gruppe (Kreditinstitut, sonstige) über alle Restlaufzeiten:
 * Eine Umgliederung zwischen ihnen ändert die Schuld nicht. Nur Gruppen mit Darlehen in Haben, und nur, wenn der Bestand
 * aller ihrer Darlehen zum Tag bekannt ist.
 */
export function darlehenAbgleich(
  kontenrahmen: Kontenrahmen,
  darlehen: readonly { geber: Darlehensgeber; bestand: Cents | null }[],
  salden: readonly { account: string; saldo: Cents }[],
): DarlehenAbweichung[] {
  return DARLEHENSGEBER_KEYS.flatMap((geber) => {
    const gruppe = darlehen.filter((d) => d.geber === geber);
    if (gruppe.length === 0 || gruppe.some((d) => d.bestand === null)) return [];
    const konten: string[] = Object.values(DARLEHEN_KONTEN[kontenrahmen][geber]);
    const summe = gruppe.reduce((s, d) => s + d.bestand!, 0);
    const journal = salden.reduce((s, z) => (konten.includes(z.account) ? s - z.saldo : s), 0);
    return summe === journal ? [] : [{ geber, konten, darlehen: summe, journal }];
  });
}

/** Die Abweichung als Satz, mit dem, was meist dahintersteckt */
export function darlehenAbgleichText({ geber, konten, darlehen, journal }: DarlehenAbweichung, tag: string): string {
  const wer = geber === "bank" ? "Kreditinstitute" : "andere Darlehensgeber";
  const liste = `${konten.slice(0, -1).join(", ")} und ${konten.at(-1)}`;
  return `Zum ${datumDeutsch(tag)} passen Darlehen und Journal nicht zusammen: Unter Geld › Darlehen stehen für ${wer} ${formatEuro(darlehen)}, auf den Konten ${liste} ${formatEuro(journal)}. Meist fehlt die Restschuld in der Eröffnung. Sonst ist eine Schuld nicht als Darlehen angelegt, oder jemand hat von Hand auf diese Konten gebucht.`;
}
