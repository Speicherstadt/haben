import { lohnAbgabenPosten, lohnPosten, type LiquiditaetsPosten } from "@haben/core";
import { lohnStand, lohnVorschau } from "../lohn/index.ts";
import type { Kontext } from "./kontext.ts";

/**
 * Schalter „Lohn in der Liquiditätsvorschau“: die Einstellung (null = automatisch), was automatisch gilt (eine Abrechnung
 * ist festgeschrieben oder die eines Lohnbüros gebucht) und ob es Mitarbeiter gibt
 */
export interface LohnSchalter {
  einstellung: boolean | null;
  automatisch: boolean;
  mitarbeiter: boolean;
}

/*
 * Lohn (#1381): Automatisch zählt er, sobald eine nicht stornierte Abrechnung in Haben festgeschrieben oder eine externe unter
 * „Extern abgerechnet“ gebucht ist (#2159); wer extern abrechnet und den Lohn als Beleg bucht, hätte ihn sonst doppelt. Die Einstellung in den Firmendaten übersteuert das. Posten und Hinweise
 * rechnet `lohnPosten` (liquiditaet-lohn.ts) aus den Daten des Moduls `lohn`. Lohn trägt keine Umsatzsteuer: Beschäftigte sind
 * nicht selbständig tätig (§ 2 Abs. 2 Nr. 1 UStG, https://www.gesetze-im-internet.de/ustg_1980/__2.html).
 */
export async function lohnPostenLaden(k: Kontext): Promise<{ posten: LiquiditaetsPosten[]; hinweise: string[]; schalter: LohnSchalter }> {
  const stand = await lohnStand();
  const schalter = { einstellung: k.liquiditaetLohn, automatisch: stand.gebucht, mitarbeiter: stand.mitarbeiter };
  if (!(k.liquiditaetLohn ?? stand.gebucht)) return { posten: [], hinweise: [], schalter };
  const eingabe = { heute: k.heute, bis: k.bis, bundesland: k.bundesland, bankdatenAb: k.bankdatenAb, ...(await lohnVorschau(k.heute, k.bis)) };
  const lohn = lohnPosten(eingabe);
  const abgaben = lohnAbgabenPosten(eingabe);
  return { posten: [...lohn.posten, ...abgaben.posten], hinweise: [...new Set([...lohn.hinweise, ...abgaben.hinweise])], schalter };
}
