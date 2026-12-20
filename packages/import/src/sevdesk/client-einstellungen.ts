import { z } from "zod";
import { json, pages } from "./anfragen.ts";
import { type SevdeskClient, connectionOf } from "./client.ts";
import { type SevSettingsHistory, sevSettingsHistorySchema } from "./einstellungen.ts";
import { sevProfitAndLossSchema, sevYearRange } from "./euer.ts";

/* Abrufe zu Einstellungen und Gewinnermittlung (#3629), beide nicht in der OpenAPI; nur lesend wie der übrige Client */

/** Verlauf der Buchhaltungseinstellungen: Versteuerung, Kleinunternehmer, Gewinnermittlung je Änderung (einstellungen.ts) */
export function sevSettingsHistory(client: SevdeskClient): AsyncGenerator<SevSettingsHistory> {
  return pages(connectionOf(client), "/SevClientBookkeepingSettingsHistory", {}, sevSettingsHistorySchema);
}

/**
 * Gewinnermittlung eines Kalenderjahres wie in der Web-App; `euer` true nach Zu- und Abfluss, false nach Belegdatum
 * (euer.ts). Die Antwort unverändert, samt aller gezählten Belege.
 */
export async function sevProfitAndLoss(client: SevdeskClient, year: number, euer: boolean): Promise<Record<string, unknown>> {
  const { startDate, endDate } = sevYearRange(year);
  const query = { startDate: String(startDate), endDate: String(endDate), actualTaxation: String(euer) };
  const data = await json(connectionOf(client), "/Aggregator/getProfitAndLossCalculation", query, z.looseObject({ objects: sevProfitAndLossSchema }));
  return data.objects as Record<string, unknown>;
}
