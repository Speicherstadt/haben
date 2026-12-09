import { runningUploadsFor } from "./umzug-lauf.ts";
import type { AccountableExport, AccountableMapping } from "@haben/import";
import { UserError } from "../../errors.ts";
import type { AccountableProgress } from "../../db/schema.ts";

/** Fehler im Accountable-Umzug; die Oberfläche zeigt die Meldung unverändert an. */
export class AccountableError extends UserError {}

/** Grenze wie beim Archiv; ein Export je Geschäftsjahr liegt weit darunter. */
export const MAX_ACCOUNTABLE_SIZE = 100 * 1024 * 1024;

/** Höchstens so viele offene Posten stehen in der Meldung; die Zahl bleibt vollständig. */
export const OPEN_ITEM_LIMIT = 50;

/** Was die Analyse ermittelt; so steht es am Lauf, damit die Oberfläche es ohne erneutes Entpacken zeigen kann. */
export type AccountableAnalysis = AccountableProgress;

/** Ein geprüfter Upload; der Lauf bekommt ihn direkt vom Aufruf, der Server hebt ihn nicht auf. */
export interface AccountableUpload {
  filename: string;
  bytes: Uint8Array;
  export: AccountableExport;
  mapping: AccountableMapping;
  analysis: AccountableAnalysis;
}

/** Läufe, die gerade im Prozess laufen; ein Neustart des Servers macht sie zu abgebrochenen Läufen. */
export const running = runningUploadsFor("accountable");
export const cancelled = new Set<string>();
