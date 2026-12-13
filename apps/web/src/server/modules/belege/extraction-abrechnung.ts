import { taxIncluded, type BasisPoints, type Cents } from "@haben/core";
import { z } from "zod";
import { decimalToCentsGerundet } from "./betrag-lesen.ts";

/*
 * Abrechnung über einen Zeitraum (#3005): Das Dokument nennt die Kosten („Ihr Anteil für den Abrechnungszeitraum“, „Ihre
 * Gesamtkosten“, „Abrechnungsbetrag“), daneben die geleisteten Vorauszahlungen oder Abschläge und daraus einen Saldo
 * („Ihr Guthaben“, „Ihre Nachzahlung“, „Restbetrag“).
 *
 * In Haben sind Vorauszahlungen und Abschläge schon beim Bezahlen Aufwand (#3012). Die Abrechnung trägt daher nur die
 * Differenz: ein Guthaben ist eine Gutschrift über den negativen Betrag („Erstattet bereits Bezahltes“), eine Nachzahlung
 * ein Beleg über den positiven. Die Kosten selbst stehen nicht als Betrag, sonst zählten die Abschläge doppelt.
 *
 * Gerechnet wird am Rechenweg des Belegs, nicht am Saldo allein: Aufwand minus Zahlungen, in der Größe, die der Beleg
 * druckt; die Richtung kommt vom Beleg, ein Storno dreht beide Vorzeichen. Geht der gedruckte Saldo nicht auf, bleibt die
 * Auslesung stehen und der Hinweis nennt den Widerspruch — geraten wird nicht.
 */

/** Die drei Zeilen einer Abrechnung, wie der Beleg sie druckt; `null` bei allen anderen Belegen */
export const abrechnungSchema = z
  .object({
    aufwand: z
      .string()
      .nullable()
      .describe("Die Kosten des Abrechnungszeitraums, etwa „Ihr Anteil für den Abrechnungszeitraum“, „Ihre Gesamtkosten“ oder „Abrechnungsbetrag“, sonst null"),
    zahlungen: z.array(z.string()).nullable().describe("Die geleisteten Vorauszahlungen und Abschläge, je Zeile ein Betrag ohne Minus, sonst null"),
    saldo: z
      .string()
      .nullable()
      .describe("Der Saldo aus Aufwand und Zahlungen, den der Beleg selbst nennt („Ihr Guthaben“, „Ihre Nachzahlung“, „Restbetrag“), ohne Minus, sonst null"),
  })
  .nullable()
  .default(null)
  .describe("Nur bei einer Abrechnung über einen Zeitraum mit Vorauszahlungen oder Abschlägen, sonst null");

export type Abrechnung = z.input<typeof abrechnungSchema>;

/** Eine Betragszeile, wie `amounts` sie führt */
export interface Betragszeile {
  taxRate: BasisPoints;
  net: Cents;
  tax: Cents;
}

/** Was die Auslesung als Betrag genommen hat, dazu die Richtung des Belegs (`istGutschrift`, ein Storno trägt minus) */
export interface Gelesen {
  amounts: readonly Betragszeile[];
  belegSign: 1 | -1;
}

/** Der Betrag des Belegs, wie der Rechenweg ihn ergibt */
export interface Abrechnungsbetrag {
  amounts: Betragszeile[];
  /** Negativ ist eine Gutschrift („Erstattet bereits Bezahltes“), positiv ein Beleg */
  gross: Cents;
  /** Vorzeichen des Betrags; bei einer Abrechnung entscheidet der Rechenweg, nicht der Belegkopf */
  richtung: 1 | -1;
}

/** Ein gedruckter Betrag ohne Richtung: Negatives egal, gefragt ist die Größe */
const groesse = (text: string | null | undefined): Cents | null => {
  const gelesen = text?.trim() ? decimalToCentsGerundet(text) : null;
  return gelesen === null ? null : Math.abs(gelesen.cents);
};

/**
 * Der Betrag mit den Betragszeilen des Belegs: Ein Beleg druckt den Saldo samt Steuersatz, Netto und Steuer stehen nicht
 * getrennt darauf. Ohne Betragszeile oder bei mehreren Steuersätzen lässt sich die Differenz nicht aufteilen; dann bleibt
 * die Auslesung stehen statt eine Aufteilung zu raten.
 */
function alsBetraege(amounts: readonly Betragszeile[], cents: Cents): Betragszeile[] | null {
  const [zeile, ...rest] = amounts;
  if (!zeile || rest.length > 0) return null;
  const tax = taxIncluded(cents, zeile.taxRate);
  return [{ taxRate: zeile.taxRate, net: cents - tax, tax }];
}

/**
 * Nimmt den Betrag aus dem Rechenweg des Belegs (#3005). `null` heißt: keine Abrechnung, oder der Rechenweg geht nicht auf
 * — dann bleibt die Auslesung stehen und ein Hinweis nennt den Grund.
 */
export function abrechnungLesen(abrechnung: Abrechnung, gelesen: Gelesen, betrag: (cents: Cents) => string, warnings: string[]): Abrechnungsbetrag | null {
  // Ohne die Kosten des Zeitraums ist es keine Abrechnung; der Saldo allein sagt nicht, was der Beleg trägt
  const aufwand = groesse(abrechnung?.aufwand);
  if (aufwand === null) return null;
  const zahlungen = (abrechnung?.zahlungen ?? []).map(groesse);
  if (zahlungen.some((z) => z === null)) {
    warnings.push("Abrechnung: eine Zahlung ist nicht lesbar — bitte den Betrag prüfen");
    return null;
  }
  const gezahlt = zahlungen.reduce<Cents>((summe, z) => summe + (z ?? 0), 0);
  const differenz = aufwand - gezahlt;
  // Nennt der Beleg einen Saldo, muss der Rechenweg ihn ergeben; sonst gehört er nicht zu diesen Zeilen
  const saldo = groesse(abrechnung?.saldo);
  if (saldo !== null && saldo !== Math.abs(differenz)) {
    warnings.push(
      `Abrechnung: ${betrag(aufwand)} Aufwand und ${betrag(gezahlt)} Zahlungen ergeben nicht den Saldo von ${betrag(saldo)} — bitte den Betrag prüfen`,
    );
    return null;
  }
  if (differenz === 0) {
    warnings.push(`Abrechnung: Aufwand und Zahlungen sind mit ${betrag(aufwand)} gleich — es bleibt kein Betrag zum Buchen`);
    return null;
  }
  // Die Richtung kommt vom Beleg: eine Gutschrift dreht beide Vorzeichen, der Saldo bleibt in sich stimmig
  const gross = gelesen.belegSign * differenz;
  const amounts = alsBetraege(gelesen.amounts, gross);
  if (amounts === null) {
    warnings.push(
      `Abrechnung: die Differenz von ${betrag(Math.abs(gross))} lässt sich nicht auf die Steuersätze des Belegs aufteilen — bitte Netto und Steuer prüfen`,
    );
    return null;
  }
  // Ohne Zahlungen im Dokument ist nichts doppelt gebucht: dann bleibt es bei den Kosten, ohne Hinweis zur Differenz.
  // Der Hinweis ersetzt keinen Vorschlag — ob Haben den Differenzbeleg anbietet, ist offen (#3005)
  if (gezahlt > 0) {
    warnings.push(
      `Abrechnung: ${betrag(aufwand)} Aufwand und ${betrag(gezahlt)} Zahlungen ergeben ${differenz < 0 ? "ein Guthaben" : "eine Nachzahlung"} von ${betrag(Math.abs(differenz))} — der Beleg trägt nur die Differenz von ${betrag(gross)}; Vorauszahlungen sind schon gebucht`,
    );
  }
  return { amounts, gross, richtung: gross < 0 ? -1 : 1 };
}
