import type { Cents } from "./money.ts";
import { ACCOUNTS, type Kontenrahmen } from "./posting.ts";

/** Verteilung in ganzen Cent. Gleiche Reste werden nach der Reihenfolge der Beteiligtennummer verteilt. */
export function gewinnanteile(gewinn: Cents, gewichte: readonly number[]): Cents[] {
  const nenner = gewichte.reduce((sum, gewicht) => sum + BigInt(gewicht), 0n);
  if (nenner <= 0n) throw new Error("Der Verteilungsschlüssel braucht ein Gesamtgewicht größer null.");
  const betrag = BigInt(Math.abs(gewinn));
  const anteile = gewichte.map((gewicht) => {
    const zaehler = betrag * BigInt(gewicht);
    return { cent: zaehler / nenner, rest: zaehler % nenner };
  });
  const uebrig = Number(betrag - anteile.reduce((sum, anteil) => sum + anteil.cent, 0n));
  // sort ist stabil: Bei gleichem Rest entscheidet die kleinere Beteiligtennummer.
  const nachRest = [...anteile].sort((a, b) => (a.rest > b.rest ? -1 : a.rest < b.rest ? 1 : 0));
  for (const anteil of nachRest.slice(0, uebrig)) anteil.cent += 1n;
  return anteile.map(({ cent }) => Number(gewinn < 0 ? -cent : cent));
}

/**
 * Privatkonten Vollhafter/Einzelunternehmer nach DATEV: SKR03 1800–1899, SKR04 2100–2399. In SKR04 stehen Sonderausgaben,
 * Zuwendungen und Spenden (2250, ACCOUNTS.SKR04.spenden), außergewöhnliche Belastungen und Grundstücksaufwand und -ertrag
 * hinter den Privateinlagen (2200–2399), in SKR03 davor (1820–1879). Der Block der Privateinlagen endet mit 1899 bzw. 2199.
 */
const PRIVATKONTEN: Record<Kontenrahmen, { von: number; bis: number; einlagenBis: number }> = {
  SKR03: { von: 1800, bis: 1899, einlagenBis: 1899 },
  SKR04: { von: 2100, bis: 2399, einlagenBis: 2199 },
};

/**
 * Seite eines Kontos in Einlagen und Entnahmen der Feststellung (#639): jedes Privatkonto des Kontenrahmens (PRIVATKONTEN),
 * nicht nur die Sammelkonten. Einlagen sind die Konten „Privateinlagen“ (SKR03 1890–1899, SKR04 2180–2199), die übrigen
 * Privatkonten Entnahmen, etwa Privatsteuern auf 1810 bzw. 2150 oder Spenden auf 1840 bzw. 2250. Kein Privatkonto: null.
 */
export function privatSeite(kontenrahmen: Kontenrahmen, account: string): "einlage" | "entnahme" | null {
  const { von, bis, einlagenBis } = PRIVATKONTEN[kontenrahmen];
  const n = Number(account);
  if (!(n >= von && n <= bis)) return null;
  return n >= Number(ACCOUNTS[kontenrahmen].privateinlagen) && n <= einlagenBis ? "einlage" : "entnahme";
}
