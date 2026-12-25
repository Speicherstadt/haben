import type { Kontenrahmen } from "./kontenplan.ts";
import { istSteuerkonto } from "./steuerkonten.ts";

type Zeile = { account: string; debit: number; credit: number };

const summe = (zeilen: readonly Zeile[], seite: "debit" | "credit") => zeilen.reduce((s, z) => s + z[seite], 0);

/**
 * Betrag einer Buchung für die Anzeige im Journal: die Sollseite ohne Steuer, die in derselben Buchung nur von einem
 * Steuerkonto auf ein anderes geht. Bei Ist-Versteuerung bucht eine Zahlung neben Bank an Forderungen auch „Umsatzsteuer
 * nicht fällig“ an „Umsatzsteuer“, bei § 13b und innergemeinschaftlichem Erwerb stehen sich Umsatzsteuer und Vorsteuer
 * gegenüber; beides ist kein weiteres Geld. Besteht die Buchung nur aus so einer Umbuchung, ist sie selbst der Betrag.
 */
export function buchungsbetrag(kontenrahmen: Kontenrahmen, zeilen: readonly Zeile[]): number {
  const steuer = zeilen.filter((z) => istSteuerkonto(kontenrahmen, z.account));
  const soll = summe(zeilen, "debit");
  return soll - Math.min(summe(steuer, "debit"), summe(steuer, "credit")) || soll;
}
