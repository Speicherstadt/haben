import { suchform, suchformNadel } from "../../../lib/volltext.ts";

/**
 * Filter der Buchungsliste für den Suchtext (#3447): Buchungstext und Kontonamen ohne Punkt, Bindestrich, Leerzeichen
 * und Akzent („ABC“ findet „A.B.C.“, „Muller“ findet „Müller“). Bei Datum, Betrag und einer Eingabe ohne Buchstaben
 * und Ziffern (etwa nur „.“) bleibt es beim wörtlichen Vergleich; ein leeres Feld lässt alles stehen.
 */
export function journalPasst(text: string, kontonamen: readonly string[], query: string): boolean {
  const nadel = suchformNadel(query);
  if (nadel !== null) {
    // Wie die Suche auf dem Server: Der alte Name findet auch den heutigen (#4657)
    const nadeln = [nadel, nadel.replace("lexoffice", "lexwareoffice")];
    return [text, ...kontonamen].some((feld) => nadeln.some((n) => suchform(feld).includes(n)));
  }
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return text.toLowerCase().includes(q) || kontonamen.some((name) => name.toLowerCase().includes(q));
}

export { KONTO_STELLEN } from "./-konto-stellen.ts";
