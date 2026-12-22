import { z } from "zod";
import { id, str } from "./types.ts";

/*
 * Verlauf der Buchhaltungseinstellungen (GET /SevClientBookkeepingSettingsHistory, nicht in der OpenAPI), #3629. Je
 * Änderung ein Eintrag mit dem Stand danach. Bedeutung der Felder aus dem Einstellungsdialog im Code der Web-App
 * (my.sevdesk.de, 20.12.2026) und am Konto belegt (test-fixtures/sevdesk/buchhaltung-1.0/bookkeeping-settings-history.json):
 *
 * - `taxationTarget` "1" Ist-, "0" Soll-Versteuerung (`BASIC_SETTINGS_IS_DEBIT_TAXATION` hat den Wert false).
 * - `smallSettlement` "1" Kleinunternehmer.
 * - `profitDeterminationMethod` "1" EÜR, "0" GuV (`BASIC_SETTINGS_IS_EUER` hat den Wert true).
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
});
export type SevSettingsHistory = z.infer<typeof sevSettingsHistorySchema>;

export interface SevSettingsChange {
  /** Zeitpunkt der Änderung mit Zeitzone, wie `create` */
  at: string;
  /** null, wenn das Feld fehlt oder unbekannt ist */
  ist: boolean | null;
  kleinunternehmer: boolean | null;
  euer: boolean | null;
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
    .map((e) => ({
      at: e.create!,
      ist: flag(e.taxationTarget),
      kleinunternehmer: flag(e.smallSettlement),
      euer: flag(e.profitDeterminationMethod),
    }));
}

/**
 * Gewinnermittlung von sevDesk zum Jahresende (Mitternacht deutscher Zeit), wie die Web-App sie abfragt: true EÜR, false
 * GuV. Einträge ohne Angabe zählen nicht. Vor der ersten Änderung gilt deren Stand; nennt ihn kein Eintrag, die EÜR. Abruf
 * (sevdesk-einstellungen.ts in apps/web) und Sicherung aus der Web-Oberfläche (web-sicherung/plan.ts) fragen damit gleich ab.
 */
export function sevEuerAtYearEnd(changes: readonly SevSettingsChange[], year: number): boolean {
  const end = Date.UTC(year + 1, 0, 1) - 3600_000;
  const known = changes.filter((c) => c.euer != null);
  return (known.findLast((c) => Date.parse(c.at) < end) ?? known[0])?.euer ?? true;
}
