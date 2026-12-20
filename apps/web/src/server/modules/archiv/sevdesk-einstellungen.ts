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
import { kalenderjahr } from "@haben/core";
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
export async function sevdeskYears(): Promise<number[]> {
  const dates = await db.execute<{ date: string }>(sql`select distinct date::text as date from lexoffice_vouchers where source = 'sevdesk'`);
  const reports = await db.execute<{ year: number }>(sql`select distinct year from legacy_vat_reports where source = 'sevdesk'`);
  const years = new Set([...dates.map((r) => kalenderjahr(r.date)), ...reports.map((r) => Number(r.year))]);
  return [...years].sort((a, b) => a - b);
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
  // Ohne frischen Verlauf gilt der zuletzt archivierte, damit ein GuV-Jahr nicht als EÜR abgerufen wird
  const changes = history.length > 0 ? mapSevSettingsHistory(history) : await legacySettingsChanges();
  const previous = await latestList<ProfitAndLossEntry>("ProfitAndLossCalculation");
  const entries: ProfitAndLossEntry[] = [];
  for (const year of await sevdeskYears()) {
    // Wie die Web-App: EÜR nach Zu- und Abfluss, außer sevDesk stand zum Jahresende auf GuV
    const euer = settingAtYearEnd(changes, year)?.euer ?? true;
    const ok = await part(
      "ProfitAndLossCalculation",
      progress,
      signal,
      async () => {
        const objects = await sevProfitAndLoss(client, year, euer);
        if (objects) entries.push({ year, euer, objects: stripSevProfitAndLoss(objects) });
      },
      String(year),
    );
    // Ein gescheitertes Jahr behält seinen letzten Stand
    if (!ok) entries.push(...previous.filter((e) => e.year === year));
  }
  await part("ProfitAndLossCalculation", progress, signal, async () => {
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
