import { MONTHS } from "@haben/core";

/** Mehrere gleiche Termine, etwa die Voranmeldungen eines Jahres; mindestens `SERIE_AB` */
export type Serie<T> = { titel: string; fristen: T[] };

/** Ab so vielen gleichen Terminen steht eine Zeile für alle; zwei sind einzeln schneller gelesen */
const SERIE_AB = 3;

/** Arten, die je Monat oder Quartal wiederkehren; andere Titel enden auch auf ein Jahr, gehören aber nicht zusammen */
const WIEDERKEHREND = new Set(["ustva", "lsta", "zm", "vorauszahlung"]);

/** „Lohnsteuer-Anmeldung Januar 2027“, „Zusammenfassende Meldung 1. Quartal 2027“, „Gewerbesteuer-Vorauszahlung 1/2027“: Name, Zeitraum, Trenner, Jahr */
const TITEL = /^(.+?) (\d\. Quartal|\d(?=\/)|\p{Lu}\p{Ll}+)([ /])(\d{4})$/u;

/** Laufende Nummer des Jahres, Monats bzw. Quartals; sie liegen so weit auseinander, dass sie nie aufeinander folgen */
function nummer(zeitraum: string, jahr: string): number {
  if (zeitraum === "Kalenderjahr") return Number(jahr);
  const monat = (MONTHS as readonly string[]).indexOf(zeitraum);
  return monat >= 0 ? Number(jahr) * 12 + monat : Number(jahr) * 4 + Number(zeitraum[0]);
}

/**
 * Fasst wiederkehrende Fristen eines Abschnitts zu Serien zusammen, jede an der Stelle ihres ersten Termins. Nur für die
 * Anzeige; was nicht ins Muster passt (Berichtigung, Sondervorauszahlung), bleibt einzeln. Fehlt dazwischen ein Zeitraum,
 * etwa weil er schon abgegeben ist, heißt die Serie „ab Januar 2027“ statt „Januar bis Juni 2027“.
 */
export function fristenSerien<T extends { art: string; titel: string }>(fristen: readonly T[]): (T | Serie<T>)[] {
  const termine = fristen.map((frist) => {
    const [, name = "", zeitraum = "", trenner = "", jahr = ""] = (WIEDERKEHREND.has(frist.art) && TITEL.exec(frist.titel)) || [];
    return { frist, name, zeitraum, trenner, jahr };
  });
  return termine.flatMap((termin): (T | Serie<T>)[] => {
    const { frist, name, zeitraum, trenner, jahr } = termin;
    const gleiche = name ? termine.filter((t) => t.name === name) : [];
    if (gleiche.length < SERIE_AB) return [frist];
    if (gleiche[0] !== termin) return [];
    const letzter = gleiche.at(-1)!;
    const lueckenlos = nummer(letzter.zeitraum, letzter.jahr) - nummer(zeitraum, jahr) === gleiche.length - 1;
    const von = jahr === letzter.jahr ? zeitraum : `${zeitraum}${trenner}${jahr}`;
    const spanne = lueckenlos ? `${von} bis ${letzter.zeitraum}${trenner}${letzter.jahr}` : `ab ${zeitraum}${trenner}${jahr}`;
    return [{ titel: `${name} ${spanne}`, fristen: gleiche.map((t) => t.frist) }];
  });
}
