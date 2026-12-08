import type { Cents } from "@haben/core";
import { datevAccountKind, type Kontenrahmen } from "./datev-konten.ts";
import { datevZeilen, type DatevSteuerBooking, type DatevZeile } from "./datev-steuer.ts";

export interface DatevYearSums {
  einnahmen: { net: Cents; tax: Cents };
  ausgaben: { net: Cents; tax: Cents };
}

/**
 * Konten, über die die Kanzlei Umsatzsteuer und Vorsteuer im Abschluss verrechnet, ohne Steuer im Sinn der Jahressummen.
 * DATEV-Kontenrahmen 2026: SKR03 1780 und 1781 „Umsatzsteuer-Vorauszahlungen“ (1/11), 1785 und 1787 „Umsatzsteuer nach
 * § 13b UStG“, 1789 „Umsatzsteuer laufendes Jahr“, 1790 und 1791 „Umsatzsteuerverbindlichkeiten Vorjahr“ und „frühere
 * Jahre“; SKR04 3820, 3830, 3835, 3837, 3840, 3841, 3845.
 */
const VERRECHNUNG: Record<Kontenrahmen, ReadonlySet<string>> = {
  SKR03: new Set(["1780", "1781", "1785", "1787", "1789", "1790", "1791"]),
  SKR04: new Set(["3820", "3830", "3835", "3837", "3840", "3841", "3845"]),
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
