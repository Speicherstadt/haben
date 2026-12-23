import { suggestMatches, verteileVorschlaege, type MatchTransaction, type OpenItem, type Suggestion } from "@haben/core";
import { offeneMitBetrag } from "./transaction-list.ts";

type Umsatz = Omit<MatchTransaction, "kontoIban"> & { id: string; bankAccountId: string; open: number };

/**
 * Vorschläge der Umsätze aus den offenen Posten, jeder genau getroffene Posten nur bei einem Umsatz (#3739,
 * `verteileVorschlaege`). Verglichen wird mit allen offenen Umsätzen über denselben Betrag, auch auf anderen Konten: Sonst
 * hinge der Vorschlag davon ab, welche Umsätze gerade geladen sind, und die Sammelbestätigung buchte einen anderen Posten
 * als den gezeigten.
 *
 * Für eine Anfrage: Der Filter „Mit Vorschlag“ fragt Seite für Seite, und was eine Seite berechnet hat, gilt für die nächste.
 */
export function vorschlagsverteilung(items: OpenItem[], konten: readonly { id: string; iban: string | null }[]) {
  const ibans = new Map(konten.map((konto) => [konto.id, konto.iban]));
  const mitVorschlaegen = (umsatz: Umsatz) => {
    // Der offene Teil des Umsatzes; das Konto zählt für Rechnungen auf diese IBAN (#1887)
    const tx = { ...umsatz, amount: umsatz.open, kontoIban: ibans.get(umsatz.bankAccountId) ?? null };
    return { tx, vorschlaege: suggestMatches(tx, items, items.length) };
  };
  const berechnet = new Map<string, ReturnType<typeof mitVorschlaegen>>();
  /** Beträge, deren Umsätze schon geladen sind */
  const betraege = new Set<number>();
  /** Die letzte Verteilung und wie viele Umsätze sie kannte; ohne neue gilt sie weiter */
  const stand = { anzahl: 0, verteilt: new Map<string, Suggestion[]>() };
  const ergaenze = (umsaetze: readonly Umsatz[]) => {
    for (const umsatz of umsaetze) if (!berechnet.has(umsatz.id)) berechnet.set(umsatz.id, mitVorschlaegen(umsatz));
  };
  return async (umsaetze: readonly Umsatz[]): Promise<Map<string, Suggestion[]>> => {
    ergaenze(umsaetze);
    const gefragte = umsaetze.flatMap(({ id }) => berechnet.get(id)!.vorschlaege.map(({ item }) => item.open));
    const fehlende = [...new Set(gefragte)].filter((betrag) => !betraege.has(betrag));
    for (const betrag of fehlende) betraege.add(betrag);
    ergaenze(await offeneMitBetrag(fehlende));
    if (berechnet.size > stand.anzahl) Object.assign(stand, { anzahl: berechnet.size, verteilt: verteileVorschlaege([...berechnet.values()]) });
    return stand.verteilt;
  };
}

/**
 * Die besten drei Vorschläge der Detailansicht. Rechnungen und Belege verteilt sie wie die Liste, die keine Voranmeldungen
 * kennt; eine passende Voranmeldung kommt dazu, vor ihnen nur mit mehr Punkten.
 */
export async function vorschlaegeImDetail(
  umsatz: Umsatz,
  items: OpenItem[],
  voranmeldungen: OpenItem[],
  konten: Parameters<typeof vorschlagsverteilung>[1],
): Promise<Suggestion[]> {
  const posten = (await vorschlagsverteilung(items, konten)([umsatz])).get(umsatz.id) ?? [];
  const steuer = suggestMatches({ ...umsatz, amount: umsatz.open }, voranmeldungen);
  const steuerZuerst = (steuer[0]?.score ?? 0) > (posten[0]?.score ?? 0);
  return (steuerZuerst ? [...steuer, ...posten] : [...posten, ...steuer]).slice(0, 3);
}
