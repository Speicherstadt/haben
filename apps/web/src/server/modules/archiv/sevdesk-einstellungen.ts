import {
  mapSevSettingsHistory,
  sevProfitAndLoss,
  sevSettingsHistory,
  sevEuerSummen,
  stripSevProfitAndLoss,
  type SevdeskClient,
  type SevEuerSummen,
  type SevSettingsChange,
  type SevSettingsHistory,
} from "@haben/import";
import { sql } from "drizzle-orm";
import { db } from "../../db/index.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { fetchAll, latestList, part, saveList } from "./sevdesk-zusatzdaten.ts";

/*
 * Verlauf der Buchhaltungseinstellungen und Gewinnermittlung je Jahr aus sevDesk (#3629), nur ins Archiv und in den Abgleich
 * je Jahr. Haben stellt danach nichts um: Versteuerung, Kleinunternehmer und Gewinnermittlung nennt der Abgleich nur, wenn
 * sie von Haben abweichen (sevdesk-versteuerung.ts). Jeder Teil scheitert für sich wie die übrigen Zusatzdaten.
 */

type ProfitAndLossEntry = { year: number; euer: boolean; objects: unknown };

/** Stand der Einstellung am Ende des Jahres; vor der ersten Änderung gilt die erste, ohne Verlauf null */
export function settingAtYearEnd(changes: readonly SevSettingsChange[], year: number): SevSettingsChange | null {
  const end = Date.UTC(year + 1, 0, 1) - 3600_000;
  return changes.findLast((c) => Date.parse(c.at) < end) ?? changes[0] ?? null;
}

/** Jahre mit Belegen oder Voranmeldungen aus sevDesk */
async function sevdeskYears(): Promise<number[]> {
  const rows = await db.execute<{ year: number }>(sql`
    select distinct extract(year from date)::int as year from lexoffice_vouchers where source = 'sevdesk'
    union select distinct year from legacy_vat_reports where source = 'sevdesk'
    order by year`);
  return rows.map((r) => Number(r.year));
}

export async function importSevdeskSettings(
  actor: string,
  importId: string,
  client: SevdeskClient,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
): Promise<void> {
  const history: SevSettingsHistory[] = [];
  await part("SevClientBookkeepingSettingsHistory", progress, signal, async () => {
    history.push(...(await fetchAll(() => sevSettingsHistory(client))));
    // Jedes Konto hat mindestens den Eintrag vom Anlegen; leer heißt, sevDesk liefert den Verlauf nicht
    if (history.length > 0) await saveList(actor, importId, "SevClientBookkeepingSettingsHistory", history as Record<string, unknown>[], progress);
  });
  const changes = mapSevSettingsHistory(history);
  await part("ProfitAndLossCalculation", progress, signal, async () => {
    const entries: ProfitAndLossEntry[] = [];
    for (const year of await sevdeskYears()) {
      // Wie die Web-App: EÜR nach Zu- und Abfluss, außer sevDesk stand zum Jahresende auf GuV
      const euer = settingAtYearEnd(changes, year)?.euer ?? true;
      const objects = await sevProfitAndLoss(client, year, euer);
      if (objects) entries.push({ year, euer, objects: stripSevProfitAndLoss(objects) });
    }
    if (entries.length > 0) await saveList(actor, importId, "ProfitAndLossCalculation", entries, progress);
  });
}

/** Änderungen der Einstellungen laut jüngstem Abruf; leer, wenn nie abgerufen */
export async function legacySettingsChanges(): Promise<SevSettingsChange[]> {
  return mapSevSettingsHistory(await latestList<SevSettingsHistory>("SevClientBookkeepingSettingsHistory"));
}

/** Gewinnermittlung von sevDesk je Jahr laut jüngstem Abruf */
export async function legacyProfitAndLoss(): Promise<Map<number, SevEuerSummen>> {
  const entries = await latestList<ProfitAndLossEntry>("ProfitAndLossCalculation");
  return new Map(entries.map((e) => [e.year, sevEuerSummen(e.objects, e.euer)]));
}
