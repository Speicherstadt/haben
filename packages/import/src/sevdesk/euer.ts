import type { Cents } from "@haben/core";
import { z } from "zod";
import { lexToCents } from "../lexoffice/map.ts";

/*
 * Gewinnermittlung von sevDesk je Jahr (GET /Aggregator/getProfitAndLossCalculation, nicht in der OpenAPI), #3629. Die
 * Web-App ruft sie mit `startDate` und `endDate` als Unix-Zeit (Mitternacht deutscher Zeit am 1.1. und am 31.12., der
 * 31.12. zählt ganz) und `actualTaxation` auf. `actualTaxation` ist nicht die Ist-Versteuerung der Umsatzsteuer, sondern die
 * Gewinnermittlung: Die Web-App setzt dort `defaultModelCalculationProfitAndLoss` ein, true für die EÜR nach Zu- und
 * Abfluss, false für die GuV nach Belegdatum. Am Konto belegt (20.12.2026, Aufbau in
 * test-fixtures/sevdesk/buchhaltung-1.0/profit-and-loss.json, Beträge dort erfunden): Mit true zählt eine Rechnung vom
 * Dezember im Jahr ihrer Zahlung, auch in einem Jahr mit Soll-Versteuerung (2023).
 *
 * Aufbau mit true: `earnings` mit `revenue` (Betriebseinnahmen netto), `revenue_without_tax`, `taxin` (vereinnahmte
 * Umsatzsteuer) und `vatin` (Erstattung vom Finanzamt); `costs` mit `vatout` (gezahlte Vorsteuer), `taxout` (Umsatzsteuer
 * an das Finanzamt) und den Kosten je Buchungskonto in `ic`, `dc` und `de` (Abschreibungen), je mit `total`. Jeder Knoten
 * hat `value` in Euro als Zahl mit Rundungsresten und unter `objects` die gezählten Belege bzw. Positionen ganz.
 * `totalrevenue` = Einnahmen netto samt `revenue_without_tax` (im Konto 0; Haben nimmt diese Summe von sevDesk, statt selbst
 * zu addieren), `totalearnings` = Summe von `earnings`, `totalcosts` = Summe von `costs`, `profit` = Differenz. Mit false fehlen
 * `vatin`, `vatout` und `taxout`, `taxin` hat dann eine andere Bedeutung.
 */

/** Unix-Zeit für den Abruf eines Kalenderjahres, wie die Web-App: Mitternacht deutscher Zeit (im Winter UTC+1) */
export function sevYearRange(year: number): { startDate: number; endDate: number } {
  const hour = 3600;
  return { startDate: Date.UTC(year, 0, 1) / 1000 - hour, endDate: Date.UTC(year, 11, 31) / 1000 - hour };
}

const node = z.looseObject({ value: z.number().nullish() }).nullish();
const group = z.record(z.string(), z.unknown()).nullish();

export const sevProfitAndLossSchema = z.looseObject({
  earnings: z.looseObject({ revenue: node, revenue_without_tax: node, taxin: node, vatin: node }).nullish(),
  costs: z.looseObject({ vatout: node, taxout: node, ic: group, dc: group, de: group }).nullish(),
  totalrevenue: node,
  totalearnings: node,
  totalcosts: node,
  profit: node,
});
export type SevProfitAndLoss = z.infer<typeof sevProfitAndLossSchema>;

export interface SevEuerSummen {
  /** Mit `actualTaxation` true abgerufen: EÜR nach Zu- und Abfluss; sonst GuV nach Belegdatum */
  euer: boolean;
  /** Betriebseinnahmen netto, mit den steuerfreien */
  einnahmenNetto: Cents;
  /** Nur in der EÜR: vereinnahmte Umsatzsteuer */
  umsatzsteuer: Cents | null;
  /** Kosten netto ohne Vorsteuer und Umsatzsteuer an das Finanzamt, mit Abschreibungen statt Anschaffungskosten */
  ausgabenNetto: Cents;
  /** Nur in der EÜR: gezahlte Vorsteuer */
  vorsteuer: Cents | null;
  /** Nur in der EÜR: Zahlungen an das und Erstattungen vom Finanzamt */
  ustZahlungen: Cents | null;
  ustErstattungen: Cents | null;
  gewinn: Cents;
}

const euro = (n: { value?: number | null } | null | undefined) => lexToCents(n?.value ?? 0);

/** Summen aus der Antwort (`objects`); Cent je Knoten gerundet, die Ausgaben als Rest der Kosten */
export function sevEuerSummen(raw: unknown, euer: boolean): SevEuerSummen {
  const p = sevProfitAndLossSchema.parse(raw);
  const vorsteuer = euro(p.costs?.vatout);
  const ustZahlungen = euro(p.costs?.taxout);
  return {
    euer,
    einnahmenNetto: euro(p.totalrevenue),
    umsatzsteuer: euer ? euro(p.earnings?.taxin) : null,
    ausgabenNetto: euro(p.totalcosts) - (euer ? vorsteuer + ustZahlungen : 0),
    vorsteuer: euer ? vorsteuer : null,
    ustZahlungen: euer ? ustZahlungen : null,
    ustErstattungen: euer ? euro(p.earnings?.vatin) : null,
    gewinn: euro(p.profit),
  };
}

/**
 * Für das Archiv ohne die gezählten Belege unter `objects`: Die stehen schon als Belege im Archiv und machen eine Antwort
 * über ein Megabyte groß. Alles andere bleibt, auch Name und Code der Buchungskonten.
 */
export function stripSevProfitAndLoss(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw.map(stripSevProfitAndLoss);
  if (!raw || typeof raw !== "object") return raw;
  const entries = Object.entries(raw as Record<string, unknown>);
  const isNode = entries.some(([k]) => k === "value");
  return Object.fromEntries(entries.filter(([k]) => !(isNode && k === "objects")).map(([k, v]) => [k, stripSevProfitAndLoss(v)]));
}
