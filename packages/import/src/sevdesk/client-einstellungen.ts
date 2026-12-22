import { z } from "zod";
import { connectionOf, json, pages } from "./anfragen.ts";
import type { SevdeskClient } from "./client.ts";
import { type SevSettingsHistory, sevSettingsHistorySchema } from "./einstellungen.ts";
import { sevProfitAndLossSchema, sevYearRange } from "./euer.ts";

/* Abrufe zu Einstellungen und Gewinnermittlung (#3629), beide nicht in der OpenAPI; nur lesend wie der übrige Client */

/** Verlauf der Buchhaltungseinstellungen: Versteuerung, Kleinunternehmer, Gewinnermittlung je Änderung (einstellungen.ts) */
export function sevSettingsHistory(client: SevdeskClient): AsyncGenerator<SevSettingsHistory> {
  return pages(connectionOf(client), "/SevClientBookkeepingSettingsHistory", {}, sevSettingsHistorySchema);
}

/**
 * Gewinnermittlung eines Kalenderjahres wie in der Web-App; `euer` true nach Zu- und Abfluss, false nach Belegdatum
 * (euer.ts). Die Antwort unverändert, samt aller gezählten Belege; null bei einer leeren Liste statt des Objekts (nicht
 * belegt, so antworten Listen ohne Treffer).
 */
export async function sevProfitAndLoss(client: SevdeskClient, year: number, euer: boolean): Promise<Record<string, unknown> | null> {
  const { startDate, endDate } = sevYearRange(year);
  const query = { startDate: String(startDate), endDate: String(endDate), actualTaxation: String(euer) };
  const schema = z.looseObject({ objects: z.union([sevProfitAndLossSchema, z.array(z.never()).length(0)]) });
  const data = await json(connectionOf(client), "/Aggregator/getProfitAndLossCalculation", query, schema);
  return Array.isArray(data.objects) ? null : (data.objects as Record<string, unknown>);
}
