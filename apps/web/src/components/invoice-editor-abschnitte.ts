import { discountLabel, parseDiscount, parseExchangeRate } from "@haben/core";
import { formatDate } from "../lib/format.ts";
import type { InvoiceFormat } from "../lib/invoice.ts";

// Die Abschnitte des Rechnungs- und Angebotseditors, die eingeklappt stehen (#2457): was in ihrer Überschrift steht, wann sie
// von selbst offen sind und welcher Fehler an welchem Feld welchen aufklappt. Ohne React, damit es sich prüfen lässt.

export type EditorAbschnitt = "weitere" | "plan" | "anhaenge" | "rabatt";

/**
 * Anker-IDs der Überschriften, eindeutig auf der Seite: Sie benennen den Bereich (`aria-labelledby`), und über sie findet
 * der Fokus den Bereich eines Felds mit Fehler. Die Anhänge vergeben ihre ID selbst und haben keine Felder im Formular.
 */
export const ABSCHNITT_ID = { weitere: "invoice-weitere-heading", plan: "plan-heading", rabatt: "invoice-rabatt-heading" } as const;

/** Kurznamen der E-Rechnungsformate für die Überschrift; die Auswahl nennt sie ausführlich (`FORMAT_LABEL`) */
const FORMAT_KURZ: Record<InvoiceFormat, string> = { zugferd: "ZUGFeRD", "xrechnung-cii": "XRechnung (CII)", "xrechnung-ubl": "XRechnung (UBL)" };

export interface WeitereWerte {
  language: "de" | "en";
  /** null: Das Angebot hat keine Währung */
  currency: string | null;
  exchangeRate: string;
  /** null: Das Angebot hat kein E-Rechnungsformat */
  format: InvoiceFormat | null;
  /** Anhänge und Stundennachweis ins XML (#1279); beim Angebot immer false */
  attachmentsInEInvoice: boolean;
  buyerOrderReference: string;
  sellerOrderReference: string;
  despatchAdviceReference: string;
  /** Abweichende Lieferanschrift gewählt */
  delivery: boolean;
  serviceFrom: string;
  serviceTo: string;
}

function leistungKurz(von: string, bis: string): string {
  if (von && bis) return von === bis ? `Leistung ${formatDate(von)}` : `Leistung ${formatDate(von)} – ${formatDate(bis)}`;
  if (von) return `Leistung ab ${formatDate(von)}`;
  return bis ? `Leistung bis ${formatDate(bis)}` : "";
}

/** Was in „Weitere Angaben“ gesetzt ist, für die Überschrift: „Deutsch · USD (Kurs 1,0812) · ZUGFeRD · Anhänge in der E-Rechnung · Bestellnr. 4500012345“ */
export function weitereAngabenKurz(werte: WeitereWerte): string {
  const code = werte.currency?.trim().toUpperCase();
  // Nur ein Kurs, den der Editor liest; bei einem ungültigen steht der Fehler am Feld
  const kurs = parseExchangeRate(werte.exchangeRate) ? werte.exchangeRate.trim() : "";
  const nummer = (titel: string, wert: string) => wert.trim() && `${titel} ${wert.trim()}`;
  return [
    werte.language === "en" ? "Englisch" : "Deutsch",
    code && (code !== "EUR" && kurs ? `${code} (Kurs ${kurs})` : code),
    werte.format && FORMAT_KURZ[werte.format],
    werte.attachmentsInEInvoice && "Anhänge in der E-Rechnung",
    nummer("Bestellnr.", werte.buyerOrderReference),
    nummer("Auftragsnr.", werte.sellerOrderReference),
    nummer("Lieferschein", werte.despatchAdviceReference),
    werte.delivery && "Lieferanschrift",
    leistungKurz(werte.serviceFrom, werte.serviceTo),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Anfangszustand von „Weitere Angaben“: offen, wenn der Leistungszeitraum gesetzt oder „Leistung von“ Pflicht ist (Teilleistung), sonst zu */
export const weitereOffen = (serviceFrom: string, serviceTo: string, leistungPflicht: boolean): boolean => leistungPflicht || Boolean(serviceFrom || serviceTo);

const zaehle = (anzahl: number, einzahl: string, mehrzahl: string) => (anzahl === 0 ? "" : `${anzahl} ${anzahl === 1 ? einzahl : mehrzahl}`);
export const planKurz = (zeilen: number): string => zaehle(zeilen, "Teil", "Teile");
export const anhaengeKurz = (dateien: number): string => zaehle(dateien, "Datei", "Dateien");

/** Der Gesamtrabatt in der Überschrift: „5 %“ oder „100,00 €“; was sich nicht lesen lässt, wie getippt, damit der Fehler am Feld erklärt werden kann */
export function gesamtrabattKurz(text: string): string {
  const rabatt = parseDiscount(text);
  if (rabatt === null) return "";
  return rabatt === "ungültig" ? text.trim() : discountLabel(rabatt);
}

/**
 * Die Felder je Abschnitt, wie die Prüfung im Browser (`editorFieldErrors`) und der Server sie nennen: Bei einer Zod-Prüfung
 * ist es der Pfad des Fehlers (`felder` am UserError, lib/format.ts), nie der Meldungstext. Beim Server heißt die Anschrift
 * `deliveryAddress`, im Browser `delivery…` je Feld.
 */
const FELDER = {
  weitere:
    /^(serviceFrom|serviceTo|buyerOrderReference|sellerOrderReference|despatchAdviceReference|language|currency|exchangeRate|exchangeRateDate|format|delivery\w*)$/,
  plan: /^(plan|paymentPlan\w*)$/,
  rabatt: /^discount$/,
} as const;

/**
 * Die Abschnitte, in denen ein Fehler liegt, je mit dem ersten Feld, in der Reihenfolge der Meldung. Der Server nennt die
 * Pfadteile flach (`issueFelder`): Der Rabatt einer Position (`lines.0.discount`) und der Gesamtrabatt (`discount`) lassen sich
 * nicht unterscheiden. shortcut: `discount` öffnet immer den Gesamtrabatt, auch bei einem Fehler allein an einer Position;
 * lieber zu viel öffnen als einen Fehler verbergen. Eine saubere Trennung bräuchte den vollen Pfad im UserError.
 */
export function abschnitteFuerFelder(felder: readonly string[]): { abschnitt: keyof typeof FELDER; feld: string }[] {
  const treffer: { abschnitt: keyof typeof FELDER; feld: string }[] = [];
  for (const feld of felder) {
    for (const abschnitt of Object.keys(FELDER) as (keyof typeof FELDER)[]) {
      if (FELDER[abschnitt].test(feld) && !treffer.some((t) => t.abschnitt === abschnitt)) treffer.push({ abschnitt, feld });
    }
  }
  return treffer;
}
