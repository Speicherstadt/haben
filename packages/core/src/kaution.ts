import type { Discount } from "./rabatt.ts";
import { TAX_TREATMENTS, type TaxTreatment } from "./treatment.ts";

/*
 * Kaution als Position einer Rechnung (#1664). Sie ist eine Sicherheit, die der Kunde zurückbekommt, und kein Entgelt für die
 * Leistung (§ 10 Abs. 1 Satz 2 UStG, https://www.gesetze-im-internet.de/ustg_1980/__10.html): Sie zählt nur zum Gesamtbetrag, nie
 * zu Netto, Steuerzeilen und Erlös, und steht bis zur Rückzahlung als Verbindlichkeit (SKR03 1732, SKR04 3550).
 */

/** In der E-Rechnung steht die Kaution in der Kategorie E. Die Kategorien AE, K, G und O der übrigen Behandlungen lässt Haben daneben nicht zu */
const MIT_KAUTION: readonly (string | null)[] = [null, "E"];

interface BelegMitKaution {
  lines: readonly {
    kaution?: boolean | undefined;
    taxRate: number;
    unitPrice: number;
    discount?: Discount | null | undefined;
    arbeitskosten?: boolean | undefined;
  }[];
  taxTreatment: TaxTreatment;
  currency: string;
  variant: "abschlag" | "schluss" | null;
  skonto: readonly unknown[];
}

/** Was eine Rechnung mit Kaution ausschließt; null = in Ordnung oder ohne Kaution */
export function kautionProblem({ lines, taxTreatment, currency, variant, skonto }: BelegMitKaution): string | null {
  const kautionen = lines.filter((line) => line.kaution);
  if (kautionen.length === 0) return null;
  if (variant !== null) return "Eine Kaution geht nicht auf Abschlags- und Schlussrechnungen";
  if (currency !== "EUR") return "Eine Kaution geht nur in Euro";
  if (!MIT_KAUTION.includes(TAX_TREATMENTS[taxTreatment].category))
    return "Eine Kaution geht nur auf Rechnungen mit deutscher Umsatzsteuer, steuerfreie und die von Kleinunternehmern";
  // Der Satz gälte für den ganzen Zahlbetrag, die Kaution ist aber in voller Höhe zurückzuzahlen
  if (skonto.length > 0) return "Skonto geht nicht zusammen mit einer Kaution";
  if (kautionen.some((line) => line.taxRate !== 0)) return "Eine Kaution hat keine Umsatzsteuer, ihr Steuersatz ist 0";
  if (kautionen.some((line) => line.unitPrice <= 0)) return "Eine Kaution muss größer als 0 sein";
  if (kautionen.some((line) => line.discount)) return "Auf eine Kaution gibt es keinen Rabatt";
  if (kautionen.some((line) => line.arbeitskosten)) return "Eine Kaution zählt nicht zu den Arbeitskosten";
  return null;
}
