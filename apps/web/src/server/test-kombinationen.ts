import { it } from "vitest";

/*
 * Viele Buchungstests laufen über alle Kombinationen aus Kontenrahmen, Versteuerung, Leistungsdatum und Zahlungsweg. Ein
 * Fehler hängt fast immer an einem Wert oder am Zusammentreffen von zweien. Pull Request und main prüfen deshalb eine
 * Auswahl, in der jedes Paar von Werten vorkommt, nachts und vor jedem Release laufen alle (HABEN_ALLE_KOMBINATIONEN=1).
 */

/**
 * `it` für Fälle, deren Fehler im Pull Request schon andere Tests finden: Sie laufen nur nachts und vor jedem Release,
 * auch als `nachts.each(…)`
 */
export const nachts = it.skipIf(process.env.HABEN_ALLE_KOMBINATIONEN !== "1");

const paare = (fall: object): string[] => {
  const werte = Object.entries(fall).map(([name, wert]) => `${name}=${typeof wert === "function" ? String(wert) : JSON.stringify(wert)}`);
  // Ein einzelnes Feld hat kein Paar: Es zählt selbst
  return werte.length === 1 ? werte : werte.flatMap((a, i) => werte.slice(i + 1).map((b) => `${a}&${b}`));
};

/**
 * Wählt aus `faelle` so viele, dass jedes Paar von Werten aus zwei Feldern vorkommt, das es in der ganzen Liste gibt, in
 * ihrer Reihenfolge und bei jedem Lauf dieselben
 */
export function paarweise<T extends object>(faelle: readonly T[], alle = process.env.HABEN_ALLE_KOMBINATIONEN === "1"): T[] {
  if (alle) return [...faelle];
  const jeFall = faelle.map(paare);
  const offen = new Set(jeFall.flat());
  const gewaehlt = new Set<number>();
  while (offen.size > 0) {
    let beste = 0;
    let meiste = 0;
    for (const [i, eigene] of jeFall.entries()) {
      const neue = eigene.filter((paar) => offen.has(paar)).length;
      if (neue > meiste) [beste, meiste] = [i, neue];
    }
    gewaehlt.add(beste);
    for (const paar of jeFall[beste]!) offen.delete(paar);
  }
  return faelle.filter((_, i) => gewaehlt.has(i));
}
