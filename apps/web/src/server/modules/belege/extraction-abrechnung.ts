import type { BasisPoints, Cents } from "@haben/core";
import { z } from "zod";
import { decimalToCentsGerundet } from "./betrag-lesen.ts";

/*
 * Abrechnung über einen Zeitraum mit Vorauszahlungen (#3005): Das Dokument nennt die Kosten („Ihr Anteil für den
 * Abrechnungszeitraum“, „Ihre Gesamtkosten“, „Abrechnungsbetrag“), daneben die geleisteten Vorauszahlungen oder Abschläge
 * und daraus einen Saldo („Ihr Guthaben“, „Ihre Nachzahlung“, „noch zu zahlender Betrag“, „Restbetrag“). Gebucht wird der
 * Aufwand, nicht der Saldo: Der Saldo ist die Zahlung, die nach Abzug des schon Gezahlten übrig bleibt.
 *
 * Die Anweisung sagt dem Modell, den Aufwand als Gesamtbetrag zu nehmen. Dieses Modul prüft die Antwort am Rechenweg des
 * Belegs: Geht der Saldo aus Aufwand und Zahlungen auf und steht der gelesene Betrag auf dem Saldo, wird der Aufwand
 * übernommen. Geht er nicht auf, bleibt die Antwort stehen und der Hinweis nennt den Widerspruch — geraten wird nicht.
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
      .describe(
        "Der Saldo aus Aufwand und Zahlungen, etwa „Ihr Guthaben“, „Ihre Nachzahlung“, „noch zu zahlender Betrag“ oder „Restbetrag“, ohne Minus, sonst null",
      ),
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

/** Was die Auslesung als Betrag genommen hat */
export interface Gelesen {
  amounts: Betragszeile[];
  gross: Cents | null;
  /** Vorzeichen des Belegkopfs: eine Gutschrift trägt minus */
  belegSign: 1 | -1;
}

/** Ein gedruckter Betrag ohne Richtung: Negatives egal, gefragt ist die Größe */
const betragInCent = (text: string | null): Cents | null => {
  const gelesen = text ? decimalToCentsGerundet(text) : null;
  return gelesen === null ? null : Math.abs(gelesen.cents);
};

/**
 * Der Aufwand als Betragszeilen: Steht auf dem Beleg keine Umsatzsteuer je Zeile, ist das Netto der Aufwand. Nennt er einen
 * Satz, wird Netto und Steuer aus dem Brutto des Aufwands gerechnet — so steht es bei einem Beleg, der nur das Brutto
 * druckt. Mehrere Sätze lassen sich so nicht umrechnen; dann bleibt es bei den gelesenen Zeilen und der Hinweis sagt es.
 */
function alsBetraege(amounts: readonly Betragszeile[], aufwand: Cents, sign: 1 | -1): Betragszeile[] | null {
  if (amounts.length === 0) return [{ taxRate: 0, net: sign * aufwand, tax: 0 }];
  const [zeile, ...rest] = amounts;
  if (!zeile || rest.length > 0) return null;
  if (zeile.taxRate === 0) return [{ taxRate: 0, net: sign * aufwand, tax: 0 }];
  const net = Math.round((aufwand * 10_000) / (10_000 + zeile.taxRate));
  return [{ taxRate: zeile.taxRate, net: sign * net, tax: sign * (aufwand - net) }];
}

/**
 * Nimmt den Aufwand statt des Saldos, wenn der Rechenweg des Belegs es belegt. null heißt: nichts zu ändern — der Beleg
 * nennt keinen Aufwand und keinen Saldo, beide sind gleich, der Saldo geht nicht auf, oder die Auslesung traf den Aufwand
 * schon selbst.
 */
export function abrechnungUebernehmen(
  abrechnung: Abrechnung,
  gelesen: Gelesen,
  betrag: (cents: Cents) => string,
  warnings: string[],
): { amounts: Betragszeile[]; gross: Cents | null } | null {
  const aufwand = betragInCent(abrechnung?.aufwand ?? null);
  const saldo = betragInCent(abrechnung?.saldo ?? null);
  // Ohne Saldo ist es keine Abrechnung; sind beide gleich, gibt es nichts zu entscheiden
  if (aufwand === null || saldo === null || aufwand === saldo) return null;
  const zahlungen = (abrechnung?.zahlungen ?? []).map(betragInCent);
  // Eine unlesbare Zahlungszeile: Der Rechenweg fehlt, also wird nicht umgerechnet
  if (zahlungen.some((z) => z === null)) return null;
  const gezahlt = zahlungen.reduce<Cents>((summe, z) => summe + (z ?? 0), 0);
  const sum = gelesen.amounts.reduce((summe, a) => summe + a.net + a.tax, 0);
  // Nur wenn der gelesene Betrag der Saldo ist, ist die Auslesung die Zahlung statt des Aufwands. Saldo und Aufwand
  // stehen ohne Richtung auf dem Beleg, die Beträge tragen das Vorzeichen des Belegs: auf einer Gutschrift mit
  // `vorzeichen: minus` ist die Summe negativ, während der Saldo positiv gelesen wird.
  const sumIstSaldo = Math.abs(sum) === saldo;
  const grossIstSaldo = gelesen.gross !== null && Math.abs(gelesen.gross) === saldo;
  if (!sumIstSaldo && !grossIstSaldo) return null;
  // Der Rechenweg des Dokuments: Aufwand minus Zahlungen ist die Nachzahlung, Zahlungen minus Aufwand das Guthaben
  if (Math.abs(aufwand - gezahlt) !== saldo) {
    warnings.push(
      `Abrechnung: ${betrag(aufwand)} Aufwand und ${betrag(gezahlt)} Zahlungen ergeben nicht den Saldo von ${betrag(saldo)} — bitte den Betrag prüfen`,
    );
    return null;
  }
  const sign = gelesen.belegSign;
  const gross = grossIstSaldo ? sign * aufwand : gelesen.gross;
  const amounts = sumIstSaldo ? alsBetraege(gelesen.amounts, aufwand, sign) : gelesen.amounts;
  if (amounts === null) {
    warnings.push(`Abrechnung: die Beträge tragen den Saldo ${betrag(saldo)}, nicht die Kosten von ${betrag(aufwand)} — bitte Netto und Steuer prüfen`);
    return { amounts: gelesen.amounts, gross };
  }
  warnings.push(`Abrechnung: als Betrag des Belegs gilt der Aufwand von ${betrag(aufwand)}; der Saldo von ${betrag(saldo)} ist die Zahlung`);
  return { amounts, gross };
}
