import { ACCOUNTS, type Cents, DATEV_13B_OHNE_SATZ, ustVerrechnungskonten } from "@haben/core";
import { datevAccountKind, type Kontenrahmen } from "./datev-konten.ts";
import { datevZeilen, type DatevSteuerBooking, type DatevZeile } from "./datev-steuer.ts";

export interface DatevYearSums {
  einnahmen: { net: Cents; tax: Cents };
  ausgaben: { net: Cents; tax: Cents };
}

/** „Umsatzsteuer nach § 13b UStG“ ohne Satz und zu 19 % im DATEV-Kontenrahmen 2026: SKR03 1785 und 1787, SKR04 3835 und 3837 */
const ust13b = (kontenrahmen: Kontenrahmen) => [DATEV_13B_OHNE_SATZ[kontenrahmen].ust, ACCOUNTS[kontenrahmen].ustRc];

/**
 * Konten, über die die Kanzlei Umsatzsteuer und Vorsteuer im Abschluss verrechnet, ohne Steuer im Sinn der Jahressummen:
 * die Verrechnungskonten aus @haben/core (Vorauszahlungen, 1/11, laufendes Jahr, Vorjahr, frühere Jahre) und § 13b.
 */
const VERRECHNUNG: Record<Kontenrahmen, ReadonlySet<string>> = {
  SKR03: new Set([...ustVerrechnungskonten("SKR03"), ...ust13b("SKR03")]),
  SKR04: new Set([...ustVerrechnungskonten("SKR04"), ...ust13b("SKR04")]),
};

/** Erlös, Aufwand, Umsatz- oder Vorsteuer einer Zeile: Steuer aus der Buchung nach ihrer Art, sonst nach dem Kontenbereich */
function art(kontenrahmen: Kontenrahmen, zeile: DatevZeile) {
  if (zeile.person) return null;
  if (zeile.steuer) return zeile.steuer === "ust" ? "ust" : "vst";
  return datevAccountKind(kontenrahmen, zeile.account, 4);
}

/**
 * Einnahmen, Ausgaben, Umsatz- und Vorsteuer aus einem Buchungsstapel, zum Abgleich, wenn keine Belege per API
 * vorliegen. Erlöse und Aufwand nach Kontenklasse, die Steuer wie DATEV (datev-steuer.ts) oder aus Buchungen auf den
 * Steuerkonten. Bei § 13b und beim innergemeinschaftlichen Erwerb zählt nur der Nettobetrag, ohne die gleich hohe Umsatz-
 * und Vorsteuer: So stehen solche Belege auch per API in den Summen (Steuer 0), und im Mischjahr passen beide Teile
 * zusammen. Umbuchungen zwischen Steuerkonten zählen nicht: Mit ihnen verrechnet die Kanzlei im Abschluss Umsatzsteuer und
 * Vorsteuer, sonst stünde die Steuer des Jahres am Ende bei null oder im Minus.
 */
export function datevYearSums(bookings: readonly DatevSteuerBooking[], kontenrahmen: Kontenrahmen): DatevYearSums {
  const sums: DatevYearSums = { einnahmen: { net: 0, tax: 0 }, ausgaben: { net: 0, tax: 0 } };
  const steuerkonto = (zeile: DatevZeile) => {
    const k = art(kontenrahmen, zeile);
    return k === "ust" || k === "vst" || VERRECHNUNG[kontenrahmen].has(zeile.account);
  };
  for (const b of bookings) {
    const { zeilen } = datevZeilen(b, kontenrahmen);
    if (zeilen.slice(0, 2).every(steuerkonto)) continue;
    for (const zeile of zeilen) {
      if (zeile.selbstgeschuldet) continue;
      const k = art(kontenrahmen, zeile);
      if (k === "erloese") sums.einnahmen.net -= zeile.saldo;
      else if (k === "ust") sums.einnahmen.tax -= zeile.saldo;
      else if (k === "aufwand") sums.ausgaben.net += zeile.saldo;
      else if (k === "vst") sums.ausgaben.tax += zeile.saldo;
    }
  }
  return sums;
}
