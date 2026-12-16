import type { Abschluss, Gesellschafterbeschluss, Kontenrahmen } from "@haben/core";
import { sha256Of } from "../../storage.ts";

/** Der Jahressperrwert erfasst keine Vorjahresbuchungen; deren Vorträge gehören aber zu Bilanz und Ergebnisverwendung. */
export function beschlussZahlenPruefwert(year: number, report: Abschluss, kontenrahmen: Kontenrahmen): string {
  const posten = (werte: Record<string, number>) => Object.entries(werte).sort(([a], [b]) => a.localeCompare(b));
  const konten = Object.entries(report.konten)
    .flatMap(([posten, zeilen]) => zeilen.map(({ account, saldo }) => [posten, account, saldo] as const))
    .sort(([pa, ka], [pb, kb]) => pa.localeCompare(pb) || ka.localeCompare(kb));
  // Feste Version und sortierte Einträge: Eine andere Reihenfolge im Bericht ist keine andere Abschlussfassung.
  return sha256Of(new TextEncoder().encode(JSON.stringify({ version: 1, year, kontenrahmen, bilanz: posten(report.bilanz), guv: posten(report.guv), konten })));
}

/** Alte unveränderliche Vorlagen bleiben abrufbar; ohne vollständigen Bezug bestätigen sie keine aktuellen Abschlusszahlen. */
export function beschlussZahlenFehler(snapshot: Gesellschafterbeschluss, report: Abschluss, kontenrahmen: Kontenrahmen): string | null {
  if (!snapshot.abschlussZahlenPruefwert)
    return "Die Vorlage hat noch keinen Prüfwert der vollständigen Abschlusszahlen. Erstelle eine neue Vorlage und lege das zugehörige unterschriebene Protokoll ab.";
  return snapshot.abschlussZahlenPruefwert === beschlussZahlenPruefwert(snapshot.year, report, kontenrahmen)
    ? null
    : "Die Vorlage gehört nicht mehr zum aktuellen Jahresabschluss einschließlich Vorträgen. Prüfe den Abschluss und erstelle eine neue Beschlussvorlage.";
}
