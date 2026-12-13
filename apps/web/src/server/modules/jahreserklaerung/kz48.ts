import { paragraph4Nummer, paragraph4NummerAusVorschrift, paragraph4NummerText, steuerfreiEinordnung, type Cents, type Paragraph4Nummer } from "@haben/core";
import type { RevenueSource } from "../umsatzsteuer/index.ts";

export interface Kz48Gesperrt {
  /** Rechnungsnummer, „Kasse“ bei einer Bareinnahme ohne Rechnung oder der Monat bei Buchungen ohne Rechnung */
  quelle: string;
  /** Befreiungsgrund der Rechnung bzw. der Text der Bareinnahme */
  text: string;
  betrag: Cents;
  /** nummer: keine lesbare oder zuordenbare Nummer; hilfsumsatz: § 4 Nr. 8 a–h, 9 a, 10 (UStAE 19.3 Abs. 2) */
  grund: "nummer" | "hilfsumsatz";
}

export interface Kz48Ergebnis {
  /** Summen in Cent; der Aufrufer bringt sie wie die anderen Bemessungsgrundlagen auf volle Euro */
  zeile46: Cents;
  zeile47: Cents;
  /** Nummern der Zeile 47 aufsteigend nach Nummer, dann Buchstabe, als Text fürs Feld E3104501 („8 i, 14, 21“) */
  nummern: string;
  zeile49: Cents;
  vorschrift49: string;
  gesperrt: Kz48Gesperrt[];
}

function nummernText(nummern: Map<string, Paragraph4Nummer>) {
  return [...nummern.values()]
    .sort((a, b) => a.nummer - b.nummer || paragraph4NummerText(a).localeCompare(paragraph4NummerText(b)))
    .map(paragraph4NummerText)
    .join(", ");
}

/** Kz 48 aus Rechnungen und Direktbuchungen. Was sich im Journal keiner Quelle zuordnen lässt, bleibt gesperrt. */
export function kz48Einordnen(months: readonly { kz48: Cents; kz48Kleinunternehmer: Cents; revenue: readonly RevenueSource[] }[], year: number): Kz48Ergebnis {
  const betraege: Record<46 | 47 | 49, Cents[]> = { 46: [], 47: [], 49: [] };
  const nummern = { 47: new Map<string, Paragraph4Nummer>(), 49: new Map<string, Paragraph4Nummer>() };
  const gesperrt: Kz48Gesperrt[] = [];
  for (const source of months.flatMap((m) => m.revenue)) {
    if (source.treatment !== "steuerfrei") continue;
    const nummer = source.exemptionProvision ? paragraph4NummerAusVorschrift(source.exemptionProvision) : paragraph4Nummer(source.exemptionReason ?? "");
    const einordnung = steuerfreiEinordnung(nummer, source.ancillary);
    if ("zeile" in einordnung) {
      betraege[einordnung.zeile].push(source.base);
      if (einordnung.zeile !== 46) nummern[einordnung.zeile].set(paragraph4NummerText(einordnung.nummer), einordnung.nummer);
      continue;
    }
    gesperrt.push({
      quelle: source.type === "kasse" ? "Kasse" : source.number,
      text: source.type === "kasse" ? source.customer : (source.exemptionReason ?? ""),
      betrag: source.base,
      grund: einordnung.gesperrt,
    });
  }
  months.forEach((month, i) => {
    const ausQuellen = month.revenue.filter((r) => r.treatment === "steuerfrei").reduce((s, r) => s + r.base, 0);
    // Umsätze als Kleinunternehmer zählt die Voranmeldung in Kz 48 (#1268); in die Zeilen 46/47/49 (§ 4 UStG) gehören sie nicht
    const rest = month.kz48 - month.kz48Kleinunternehmer - ausQuellen;
    if (rest !== 0) gesperrt.push({ quelle: `Buchungen ohne Rechnung ${String(i + 1).padStart(2, "0")}/${year}`, text: "", betrag: rest, grund: "nummer" });
  });
  const summe = (zeile: 46 | 47 | 49) => betraege[zeile].reduce((s, b) => s + b, 0);
  const nummern49 = nummernText(nummern[49]);
  return {
    zeile46: summe(46),
    zeile47: summe(47),
    nummern: nummernText(nummern[47]),
    zeile49: summe(49),
    // Im Vordruck steht vor E3104901 nur „nach §“, vor E3104501 schon „nach § 4 Nummer“.
    vorschrift49: nummern49 ? `4 Nr. ${nummern49}` : "",
    gesperrt,
  };
}
