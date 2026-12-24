import { isSaldenvortrag } from "./datev-eroeffnung.ts";
import type { EuerLineKey } from "./euer.ts";
import { euerZuordnung } from "./journal-euer.ts";
import type { JournalZeile } from "./journal-kennzahlen.ts";
import type { Cents } from "./money.ts";
import { datumDeutsch } from "./period.ts";
import { istForderungskonto, istOffenerPostenKonto } from "./personenkonten.ts";
import { ACCOUNTS, type Kontenrahmen } from "./posting.ts";
import { steuerWeichtVomSatzAb } from "./steuer-satz.ts";

/*
 * Offene Rechnungen, die ein übernommenes Journal nur als Saldenvortrag kennt: Forderung an 9000 und Umsatzsteuer statt an
 * Erlös und Umsatzsteuer. Ihre Zahlung ist im Jahr des Zuflusses ganz Betriebseinnahme (§ 11 Abs. 1 Satz 1 EStG), netto in
 * Zeile 15 und die Steuer in Zeile 17 (Anleitung zur Anlage EÜR 2026).
 */

type Betragszeile = Pick<JournalZeile, "account" | "debit" | "credit">;

/** Hinweis an einer Zeile der EÜR */
export interface VortragsHinweis {
  text: string;
  zeile: EuerLineKey;
}

const habenSaldo = (zeilen: readonly Betragszeile[]): Cents => zeilen.reduce((s, z) => s + z.credit - z.debit, 0);

/**
 * Die Zeilen der ursprünglichen Rechnung aus ihrem Vortrag: 9000 steht für den Erlös. Nur wenn die Steuer zu einem Satz auf
 * den ganzen Betrag passt, gehört das Netto ganz in Zeile 15; sonst null, denn ein steuerfreier Teil stünde in Zeile 16.
 */
export function vorgetrageneRechnung<Z extends Betragszeile>(kr: Kontenrahmen, buchung: readonly Z[]): Z[] | null {
  const zeilen = buchung.filter((z) => !istOffenerPostenKonto(kr, z.account));
  const vortrag = zeilen.filter((z) => isSaldenvortrag(z.account));
  const steuer = zeilen.filter((z) => euerZuordnung(kr, z.account, "importZahlung") === "vereinnahmteUst");
  if (vortrag.length + steuer.length < zeilen.length) return null;
  const [net, tax] = [habenSaldo(vortrag), habenSaldo(steuer)];
  const satz = tax === 0 ? undefined : ([1900, 700] as const).find((taxRate) => steuerWeichtVomSatzAb([{ taxRate, net, tax }]).length === 0);
  return satz ? zeilen.map((z) => (isSaldenvortrag(z.account) ? { ...z, account: ACCOUNTS[kr].erloese[satz] } : z)) : null;
}

/** Zahlungen auf einen Vortrag, aus dem sich die Rechnung nicht ergibt, zählen nicht; je Stichtag derselbe Text */
export function vortragOhneRechnung(kr: Kontenrahmen, datum: string, buchung: readonly Betragszeile[]): VortragsHinweis {
  const forderung = buchung.some((z) => istForderungskonto(kr, z.account));
  const [posten, art, grund] = forderung
    ? ["Forderungen", "Einnahme", "Er weist keine Umsatzsteuer aus, die mit 19 % oder 7 % zum ganzen Betrag passt"]
    : ["Verbindlichkeiten", "Ausgabe", "Er nennt den Aufwand nicht"];
  return {
    text: `Zahlungen auf ${posten} aus dem Saldenvortrag vom ${datumDeutsch(datum)} zählen nicht als ${art}: ${grund}. Kläre die Beträge mit deiner Steuerberatung.`,
    // Zeilen, die auch mit 0 € in der EÜR stehen (euer.ts): Sonst fehlte der Hinweis dort
    zeile: forderung ? "einnahmenSteuerpflichtig" : "vorsteuer",
  };
}

/**
 * Steuerpflichtige Erlöse, die eine Buchung gegen den Saldenvortrag bucht. So wird eine vorgetragene Rechnung von Hand
 * nachgebucht, damit ihr Erlös zählt; Erfolgssummen mitten im Jahr sehen genauso aus.
 */
export const erloesGegenVortrag = (kr: Kontenrahmen, buchung: readonly Betragszeile[]): Cents =>
  buchung.some((z) => isSaldenvortrag(z.account)) ? habenSaldo(buchung.filter((z) => euerZuordnung(kr, z.account) === "einnahmenSteuerpflichtig")) : 0;

export const VORTRAG_NACHGEBUCHT: VortragsHinweis = {
  text: "Das übernommene Journal bucht Erlöse gegen den Saldenvortrag, und Zahlungen auf vorgetragene Rechnungen zählen schon selbst als Einnahme. Sind es dieselben Rechnungen, zählen sie doppelt: Nimm die Erlöse dann mit einer Gegenbuchung im Datenimport zurück.",
  zeile: "einnahmenSteuerpflichtig",
};
