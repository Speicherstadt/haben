import { z } from "zod";
import { id, ref, str } from "./types.ts";

/*
 * Verlauf der Buchhaltungseinstellungen (GET /SevClientBookkeepingSettingsHistory, nicht in der OpenAPI), #3629. Je
 * Änderung ein Eintrag mit dem Stand danach. Bedeutung der Felder aus dem Einstellungsdialog im Code der Web-App
 * (my.sevdesk.de, 20.12.2026) und am Konto belegt (test-fixtures/sevdesk/buchhaltung-1.0/bookkeeping-settings-history.json):
 *
 * - `taxationTarget` "1" Ist-, "0" Soll-Versteuerung (`BASIC_SETTINGS_IS_DEBIT_TAXATION` hat den Wert false).
 * - `smallSettlement` "1" Kleinunternehmer.
 * - `profitDeterminationMethod` "1" EÜR, "0" GuV (`BASIC_SETTINGS_IS_EUER` hat den Wert true).
 * - `accountingSystem.id` 1 SKR03, 2 SKR04 (GET /AccountingSystem).
 * - `create` ist der Zeitpunkt der Änderung. Ab welchem Monat sie galt, wählt man im Dialog, gespeichert wird es hier
 *   nicht: Am Konto stand die Umstellung auf Ist am 29.12.2023, die Voranmeldung für das 4. Quartal 2023 war schon Ist.
 */

export const sevSettingsHistorySchema = z.looseObject({
  id,
  objectName: str,
  create: str,
  smallSettlement: str,
  taxationTarget: str,
  profitDeterminationMethod: str,
  accountingSystem: ref,
});
export type SevSettingsHistory = z.infer<typeof sevSettingsHistorySchema>;

export interface SevSettingsChange {
  /** Zeitpunkt der Änderung mit Zeitzone, wie `create` */
  at: string;
  /** null, wenn das Feld fehlt oder unbekannt ist */
  ist: boolean | null;
  kleinunternehmer: boolean | null;
  euer: boolean | null;
  kontenrahmen: "SKR03" | "SKR04" | null;
}

function flag(value: string | null | undefined): boolean | null {
  if (value === "1") return true;
  if (value === "0") return false;
  return null;
}

/** Einträge ohne Zeitpunkt fehlen; nach Zeitpunkt aufsteigend, bei gleichem nach Kennung */
export function mapSevSettingsHistory(entries: readonly SevSettingsHistory[]): SevSettingsChange[] {
  return entries
    .filter((e) => e.create && Number.isFinite(Date.parse(e.create)))
    .sort((a, b) => Date.parse(a.create!) - Date.parse(b.create!) || Number(a.id) - Number(b.id))
    .map((e) => {
      const system = e.accountingSystem?.id == null ? null : String(e.accountingSystem.id);
      return {
        at: e.create!,
        ist: flag(e.taxationTarget),
        kleinunternehmer: flag(e.smallSettlement),
        euer: flag(e.profitDeterminationMethod),
        kontenrahmen: system === "1" ? "SKR03" : system === "2" ? "SKR04" : null,
      };
    });
}

/** Stand der Einstellung am Ende des Jahres (Mitternacht deutscher Zeit); vor der ersten Änderung gilt die erste, ohne Verlauf null */
export function settingAtYearEnd(changes: readonly SevSettingsChange[], year: number): SevSettingsChange | null {
  const end = Date.UTC(year + 1, 0, 1) - 3600_000;
  return changes.findLast((c) => Date.parse(c.at) < end) ?? changes[0] ?? null;
}
