import { suggestMatches, verteileVorschlaege, type MatchTransaction, type OpenItem, type Suggestion } from "@haben/core";
import { offeneMitBetrag } from "./transaction-list.ts";

type Umsatz = Omit<MatchTransaction, "kontoIban"> & { id: string; bankAccountId: string; open: number };

/**
 * Vorschläge der Umsätze aus den offenen Posten, jeder genau getroffene Posten nur bei einem Umsatz (#3739,
 * `verteileVorschlaege`). Verglichen wird mit allen offenen Umsätzen über denselben Betrag, auch auf anderen Konten: Sonst
 * hinge der Vorschlag davon ab, welche Umsätze gerade geladen sind, und die Sammelbestätigung buchte einen anderen Posten
 * als den gezeigten.
 */
export async function verteilteVorschlaege(
  umsaetze: readonly Umsatz[],
  items: OpenItem[],
  konten: readonly { id: string; iban: string | null }[],
): Promise<Map<string, Suggestion[]>> {
  const ibans = new Map(konten.map((konto) => [konto.id, konto.iban]));
  const mitVorschlaegen = (umsatz: Umsatz) => {
    // Der offene Teil des Umsatzes; das Konto zählt für Rechnungen auf diese IBAN (#1887)
    const tx = { ...umsatz, amount: umsatz.open, kontoIban: ibans.get(umsatz.bankAccountId) ?? null };
    return { tx, vorschlaege: suggestMatches(tx, items, items.length) };
  };
  const geladen = umsaetze.map(mitVorschlaegen);
  const betraege = new Set(geladen.flatMap(({ vorschlaege }) => vorschlaege.map(({ item }) => item.open)));
  const ids = new Set(umsaetze.map(({ id }) => id));
  const weitere = (await offeneMitBetrag([...betraege])).filter(({ id }) => !ids.has(id));
  return verteileVorschlaege([...geladen, ...weitere.map(mitVorschlaegen)]);
}
