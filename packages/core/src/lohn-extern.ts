import { type LohnBuchungErgebnis, type LohnBuchungsAbrechnung, lohnBuchung } from "./lohn-buchung.ts";
import { type Cents, formatEuro } from "./money.ts";
import type { Kontenrahmen } from "./posting.ts";
import type { Rechtsform } from "./rechtsform.ts";

/*
 * Extern abgerechneter Lohn (#2159): Das Lohnbüro, die Kanzlei oder ein anderes Lohnprogramm rechnet; Haben übernimmt nur
 * die Ergebnisse der Abrechnung und bucht sie wie eine eigene (lohnBuchung), damit die Zahlungen an Beschäftigte,
 * Finanzamt und Einzugsstelle im Bankabgleich gegen die Verbindlichkeiten laufen. Haben rechnet nichts nach, prüft nur,
 * dass die Beträge zusammenpassen: Brutto minus Steuern und Anteil des Beschäftigten zur Sozialversicherung ist die
 * Auszahlung.
 */

/** Laufender Arbeitslohn oder sonstiger Bezug wie Tantieme, Weihnachtsgeld oder Abfindung (§ 39b Abs. 2 und 3 EStG) */
export type ExternerBezug = "laufend" | "sonstig";

/** Beträge einer externen Abrechnung, wie sie das Lohnbüro ausweist; dieselbe Bedeutung wie an `payslips` */
export type ExterneLohnabrechnung = Omit<LohnBuchungsAbrechnung, "netto">;

const betrag = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Netto laut den Beträgen: Brutto minus Lohnsteuer, Soli, Kirchensteuer und Anteil des Beschäftigten */
export function externesNetto(a: ExterneLohnabrechnung): Cents {
  return a.brutto - a.lohnsteuer - a.soli - a.kirchensteuer - a.svArbeitnehmer;
}

/** Was an den Beträgen nicht stimmt; leer = buchbar, soweit es die Beträge betrifft */
export function externeAbrechnungProbleme(a: ExterneLohnabrechnung): string[] {
  const werte = [a.brutto, a.lohnsteuer, a.soli, a.kirchensteuer, a.svArbeitnehmer, a.svArbeitgeber, a.pauschsteuer, a.auszahlung];
  if (!werte.every(betrag)) return ["Die Beträge müssen ganze Cent und nicht negativ sein."];
  if (a.brutto === 0) return ["Das Brutto fehlt."];
  // Die Pauschsteuer steht im Aufwand des Arbeitgebers (wie an `payslips`); sonst meldete lohnBuchung irreführend „nur im Minijob“
  if (a.pauschsteuer > a.svArbeitgeber) return ["Die Pauschsteuer ist Teil des Aufwands des Arbeitgebers und kann nicht höher sein."];
  const netto = externesNetto(a);
  if (netto < 0) return ["Steuern und Anteil des Beschäftigten zur Sozialversicherung sind zusammen höher als das Brutto."];
  if (netto !== a.auszahlung) {
    return [
      `Brutto minus Steuern und Anteil des Beschäftigten zur Sozialversicherung ergibt ${formatEuro(netto)}, die Auszahlung ist ${formatEuro(a.auszahlung)}. Abzüge oder Zuschläge nach dem Netto, etwa Sachbezüge, Vorschüsse oder ein Zuschuss zur Krankenversicherung, bucht Haben noch nicht.`,
    ];
  }
  return [];
}

/**
 * Buchungssatz der externen Abrechnung: dieselben Konten wie die eigene Lohnabrechnung (LOHN_KONTEN), ohne Steuerschlüssel.
 * Auch ein sonstiger Bezug geht auf das Lohnkonto der Beschäftigungsart; die Konten für Tantiemen und Abfindungen
 * führt Haben nicht.
 */
export function externeLohnBuchung(a: ExterneLohnabrechnung, kontenrahmen: Kontenrahmen, rechtsform: Rechtsform): LohnBuchungErgebnis {
  const probleme = externeAbrechnungProbleme(a);
  if (probleme.length > 0) return { ok: false, meldung: probleme.join(" ") };
  return lohnBuchung({ ...a, netto: a.auszahlung }, kontenrahmen, rechtsform);
}
