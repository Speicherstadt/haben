import { type LohnBuchungErgebnis, type LohnBuchungsAbrechnung, type LohnSachbezug, lohnBuchung } from "./lohn-buchung.ts";
import { type Cents, formatEuro } from "./money.ts";
import type { Kontenrahmen } from "./posting.ts";
import type { Rechtsform } from "./rechtsform.ts";

/*
 * Extern abgerechneter Lohn (#2159): Das Lohnbüro, die Kanzlei oder ein anderes Lohnprogramm rechnet; Haben übernimmt nur
 * die Ergebnisse der Abrechnung und bucht sie wie eine eigene (lohnBuchung), damit die Zahlungen an Beschäftigte,
 * Finanzamt und Einzugsstelle im Bankabgleich gegen die Verbindlichkeiten laufen. Haben rechnet nichts nach, prüft nur,
 * dass die Beträge zusammenpassen: Brutto minus Steuern und Anteil des Beschäftigten zur Sozialversicherung ist die
 * Auszahlung, abzüglich eines Sachbezugs für den Dienstwagen (#3052).
 */

/** Laufender Arbeitslohn oder sonstiger Bezug wie Tantieme, Weihnachtsgeld oder Abfindung (§ 39b Abs. 2 und 3 EStG) */
export type ExternerBezug = "laufend" | "sonstig";

/**
 * Beträge einer externen Abrechnung, wie sie das Lohnbüro ausweist; dieselbe Bedeutung wie an `payslips`. Sachbezug
 * Dienstwagen und steuerfreier Fahrtkostenzuschuss sind Teil des Bruttos (#3052); ohne Angabe 0.
 */
export type ExterneLohnabrechnung = Omit<LohnBuchungsAbrechnung, "netto"> & Partial<Pick<LohnSachbezug, "sachbezugKfz" | "fahrtkostenzuschuss">>;

const betrag = (n: number) => Number.isSafeInteger(n) && n >= 0;

/** Meldungen zum Sachbezug (#3052); das Formular zeigt sie am Feld des Sachbezugs statt an der Auszahlung */
export const SACHBEZUG_UEBER_BRUTTO = "Sachbezug Dienstwagen und Fahrtkostenzuschuss sind Teil des Bruttos und können zusammen nicht höher sein.";
export const SACHBEZUG_UEBER_NETTO = "Der Sachbezug Dienstwagen ist höher als das Netto; eine solche Abrechnung bucht Haben nicht.";

/** Netto laut den Beträgen: Brutto minus Lohnsteuer, Soli, Kirchensteuer und Anteil des Beschäftigten */
export function externesNetto(a: ExterneLohnabrechnung): Cents {
  return a.brutto - a.lohnsteuer - a.soli - a.kirchensteuer - a.svArbeitnehmer;
}

/** Was an den Beträgen nicht stimmt; leer = buchbar, soweit es die Beträge betrifft */
export function externeAbrechnungProbleme(a: ExterneLohnabrechnung): string[] {
  const { sachbezugKfz = 0, fahrtkostenzuschuss = 0 } = a;
  const werte = [
    a.brutto,
    a.lohnsteuer,
    a.soli,
    a.kirchensteuer,
    a.svArbeitnehmer,
    a.svArbeitgeber,
    a.pauschsteuer,
    a.auszahlung,
    sachbezugKfz,
    fahrtkostenzuschuss,
  ];
  if (!werte.every(betrag)) return ["Die Beträge müssen ganze Cent und nicht negativ sein."];
  if (a.brutto === 0) return ["Das Brutto fehlt."];
  // Die Pauschsteuer steht im Aufwand des Arbeitgebers (wie an `payslips`); sonst meldete lohnBuchung irreführend „nur im Minijob“
  if (a.pauschsteuer > a.svArbeitgeber) return ["Die Pauschsteuer ist Teil des Aufwands des Arbeitgebers und kann nicht höher sein."];
  if (sachbezugKfz + fahrtkostenzuschuss > a.brutto) return [SACHBEZUG_UEBER_BRUTTO];
  const netto = externesNetto(a);
  if (netto < 0) return ["Steuern und Anteil des Beschäftigten zur Sozialversicherung sind zusammen höher als das Brutto."];
  if (sachbezugKfz > netto) return [SACHBEZUG_UEBER_NETTO];
  const erwartet = netto - sachbezugKfz;
  if (erwartet === a.auszahlung) return [];
  const vergleich = `ergibt ${formatEuro(erwartet)}, die Auszahlung ist ${formatEuro(a.auszahlung)}.`;
  const sonst = "etwa Vorschüsse oder ein Zuschuss zur Krankenversicherung, bucht Haben noch nicht.";
  return sachbezugKfz === 0
    ? [
        `Brutto minus Steuern und Anteil des Beschäftigten zur Sozialversicherung ${vergleich} Einen Sachbezug für den Dienstwagen trägst du im eigenen Feld ein; andere Abzüge oder Zuschläge nach dem Netto, ${sonst}`,
      ]
    : [
        `Brutto minus Steuern, Anteil des Beschäftigten zur Sozialversicherung und Sachbezug Dienstwagen ${vergleich} Andere Abzüge oder Zuschläge nach dem Netto, ${sonst}`,
      ];
}

/**
 * Buchungssatz der externen Abrechnung: dieselben Konten wie die eigene Lohnabrechnung (LOHN_KONTEN), ohne Steuerschlüssel.
 * Auch ein sonstiger Bezug geht auf das Lohnkonto der Beschäftigungsart; die Konten für Tantiemen und Abfindungen
 * führt Haben nicht. Sachbezug Dienstwagen und Fahrtkostenzuschuss bucht lohnBuchung auf eigene Konten, den Sachbezug als
 * Erlös mit Umsatzsteuer, als Kleinunternehmer (am letzten Tag des Monats) ohne.
 */
export function externeLohnBuchung(
  a: ExterneLohnabrechnung,
  kontenrahmen: Kontenrahmen,
  rechtsform: Rechtsform,
  kleinunternehmer = false,
): LohnBuchungErgebnis {
  const probleme = externeAbrechnungProbleme(a);
  if (probleme.length > 0) return { ok: false, meldung: probleme.join(" ") };
  const { sachbezugKfz = 0, fahrtkostenzuschuss = 0, ...betraege } = a;
  return lohnBuchung({ ...betraege, netto: externesNetto(a) }, kontenrahmen, rechtsform, { sachbezugKfz, fahrtkostenzuschuss, kleinunternehmer });
}
