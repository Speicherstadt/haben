import { kalenderjahr, rundeBruch, type Cents } from "@haben/core";
import type { SevEuerSummen } from "@haben/import";
import type { LegacyPayment, LegacySource } from "../../db/schema.ts";
import { unclearFrom } from "../auswertungen/index.ts";
import { legacyPayments } from "./umzug-umsatzsteuer.ts";

/*
 * Gewinnermittlung von sevDesk neben den übernommenen Belegen aus sevDesk (#3629). sevDesk rechnet die EÜR nach Zu- und
 * Abfluss (packages/import/src/sevdesk/euer.ts); Haben rechnet für den Vergleich ebenso, aus den Einzelzahlungen der Belege:
 * je Beleg der Anteil von Netto und Steuer, der im Jahr gezahlt wurde. Stand sevDesk zum Jahresende auf GuV, zählen beide
 * nach Belegdatum. Nur Belege aus der API von sevDesk, ohne die, die weder Einnahme noch Ausgabe sind.
 */

type Beleg = {
  source: LegacySource;
  direction: "einnahme" | "ausgabe";
  date: string;
  status: string;
  net: number;
  tax: number;
  gross: number;
  payment: LegacyPayment | null;
};

export type EuerZeile = { label: string; haben: Cents | null; sevdesk: Cents | null };

export type EuerVergleich = {
  basis: "zufluss" | "belegdatum";
  zeilen: EuerZeile[];
  /** Belege mit unklarer Zahlung, die in das Jahr fallen können: Ihr Anteil fehlt in den Zahlen aus Haben */
  unklar: number;
};

/**
 * Anteil eines Belegs im Jahr: nach Zahlungen im Jahr bzw. ganz, wenn sein Datum im Jahr liegt. Die Steuer rundet über alle
 * Zahlungen bis zum Jahresende, damit Teilzahlungen über mehrere Jahre zusammen auf den Cent die Steuer des Belegs ergeben;
 * Netto ist der Rest der Zahlung. Gerundet wird symmetrisch, damit sich Rechnung und Gutschrift auch bei halben Cent aufheben.
 */
function anteil(v: Beleg, year: number, zufluss: boolean): { net: number; tax: number } {
  if (!zufluss) return v.date.startsWith(`${year}-`) ? { net: v.net, tax: v.tax } : { net: 0, tax: 0 };
  if (v.gross === 0) return { net: 0, tax: 0 };
  const payments = legacyPayments(v);
  const paidBefore = (y: number) => payments.filter((p) => kalenderjahr(p.date) < y).reduce((s, p) => s + p.amount, 0);
  const [before, through] = [paidBefore(year), paidBefore(year + 1)];
  // Der Nenner muss positiv sein; bei einer Gutschrift wechselt deshalb das Vorzeichen des Zählers mit
  const taxOn = (paid: Cents) => Number(rundeBruch(BigInt(v.tax) * BigInt(paid) * BigInt(Math.sign(v.gross)), BigInt(Math.abs(v.gross))));
  const tax = taxOn(through) - taxOn(before);
  return { net: through - before - tax, tax };
}

export function euerVergleich(year: number, rows: readonly Beleg[], sevdesk: SevEuerSummen | undefined): EuerVergleich | null {
  if (!sevdesk) return null;
  const zufluss = sevdesk.euer;
  const summe = { einnahme: { net: 0, tax: 0 }, ausgabe: { net: 0, tax: 0 } };
  const sevdeskRows = rows.filter((v) => v.source === "sevdesk");
  const unklar = zufluss ? sevdeskRows.filter((v) => unclearFrom(v, String(year))).length : 0;
  for (const v of sevdeskRows) {
    const a = anteil(v, year, zufluss);
    summe[v.direction].net += a.net;
    summe[v.direction].tax += a.tax;
  }
  const zeilen: EuerZeile[] = [
    { label: "Einnahmen netto", haben: summe.einnahme.net, sevdesk: sevdesk.einnahmenNetto },
    ...(zufluss ? [{ label: "Umsatzsteuer", haben: summe.einnahme.tax, sevdesk: sevdesk.umsatzsteuer }] : []),
    { label: "Ausgaben netto", haben: summe.ausgabe.net, sevdesk: sevdesk.ausgabenNetto },
    ...(zufluss ? [{ label: "Vorsteuer", haben: summe.ausgabe.tax, sevdesk: sevdesk.vorsteuer }] : []),
    { label: "Gewinn", haben: null, sevdesk: sevdesk.gewinn },
  ];
  return { basis: zufluss ? "zufluss" : "belegdatum", zeilen, unklar };
}
