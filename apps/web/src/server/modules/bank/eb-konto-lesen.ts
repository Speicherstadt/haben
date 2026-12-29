import {
  type EbBalance,
  type EbTransaction,
  EnableBankingApiError,
  type EnableBankingClient,
  enableBankingStatement,
  enableBankingVormerkungen,
  type ParsedStatement,
  StatementParseError,
  type Vormerkung,
} from "@haben/import";
import { formatDate } from "../../../lib/format.ts";
import type { BankConnectionAccount } from "../../db/schema.ts";
import { fehlertext } from "../../fehlertext.ts";
import { sha256Of } from "../../storage.ts";
import { bereinigeMeldung } from "../abrufprotokoll/index.ts";
import { syncStart } from "./abruf-beginn.ts";
import { BankError } from "./bank-error.ts";
import type { StoreBatchInput } from "./import-batch.ts";
import { kontokennung } from "./kontokennung.ts";

/**
 * Den Zeitraum gibt die Bank nicht heraus
 * (https://enablebanking.com/docs/faq/#can-i-find-somewhere-how-long-history-of-transactions-an-aspsp-provides). Das sagt nur der Code:
 * Den Status dazu nennt die Doku nicht, und 422 steht auch für andere Fehler, etwa WRONG_REQUEST_PARAMETERS
 * (https://github.com/2manyvcos/enable-actual/issues/30). Fehlt der Code (laut API-Referenz keine Pflicht), bleibt der Grund unklar:
 * Dann meldet Haben den Fehler, statt kürzer zu fragen.
 */
const periodRefused = (error: unknown) => error instanceof EnableBankingApiError && error.code === "WRONG_TRANSACTIONS_PERIOD";

/**
 * Betrifft nur das Konto. 401 und 403 (Zustimmung), 429 (zu viele Abrufe), 5xx und Netzwerkfehler betreffen die ganze Verbindung:
 * Der Abruf endet, und der nächste planmäßige versucht es wieder (runDueBankSyncs)
 */
const accountOnly = (error: unknown) =>
  error instanceof EnableBankingApiError && error.status >= 400 && error.status < 500 && ![401, 403, 429].includes(error.status);

/**
 * Umsätze ab dem Beginn des Abrufs; lehnt die Bank den Zeitraum ab, ab dem späteren Tag, den `syncStart` dafür nennt, mit Hinweis.
 * Bewusst ohne `strategy=longest`, das Enable Banking für den ersten Abruf empfiehlt
 * (https://enablebanking.com/docs/faq/#can-i-find-somewhere-how-long-history-of-transactions-an-aspsp-provides): Einen abgelehnten
 * Zeitraum meldet es damit nicht mehr, und Haben hielte den ganzen Zeitraum für abgerufen. Auch nach einer Ablehnung nicht: Die Antwort
 * kann leer oder kürzer als 89 Tage sein und nennt ihren Beginn nicht.
 */
async function umsaetzeHolen(api: EnableBankingClient, account: BankConnectionAccount, today: string) {
  const { from, fallback } = await syncStart(account, today);
  const holen = async (dateFrom: string, hinweise: string[] = []) => ({
    dateFrom,
    hinweise,
    transactions: await api.transactions(account.uid, dateFrom, today),
  });
  try {
    return await holen(from).catch((error: unknown) => {
      // Manche Banken geben ohne frische Anmeldung nur 90 Tage heraus. Fällt die Bank dagegen aus (408 ASPSP_TIMEOUT,
      // 400 ASPSP_ERROR), hätte sie ältere Umsätze noch: nicht kürzer fragen
      if (!fallback || !periodRefused(error)) throw error;
      return holen(fallback, [
        `Die Bank gibt Umsätze ab ${formatDate(from)} nicht heraus, abgerufen sind sie ab ${formatDate(fallback)}. Fehlende ältere lassen sich als Datei importieren.`,
      ]);
    });
  } catch (error) {
    // Ohne neuen Abrufstand hält nur dieses Konto an, auch bei einem Folgeabruf; der nächste Abruf versucht es noch einmal
    // Die Meldung bleibt an der Verbindung und im Audit-Log stehen, deshalb wie im Abrufprotokoll gekürzt
    if (accountOnly(error)) throw new BankError(`Abruf fehlgeschlagen: ${bereinigeMeldung(fehlertext(error))}`);
    throw error;
  }
}

/** Was die Bank für ein Konto liefert, gelesen und geprüft, aber noch nicht gespeichert */
export interface GelesenesKonto {
  /** Kennung für die Quellenbindung (#306); null, wenn die Bank keine nennt */
  identificationHash: string | null;
  transactions: EbTransaction[];
  balances: EbBalance[];
  statement: ParsedStatement;
  vorgemerkt: Vormerkung[];
  dateFrom: string;
  source: StoreBatchInput["source"];
}

async function holenUndLesen(api: EnableBankingClient, account: BankConnectionAccount, bank: string, today: string): Promise<GelesenesKonto> {
  const { dateFrom, hinweise, transactions } = await umsaetzeHolen(api, account, today);
  const vorgemerkt = enableBankingVormerkungen(transactions);
  const balances = await api.balances(account.uid).catch(() => []);
  const statement = enableBankingStatement({
    account: { uid: account.uid, account_id: { iban: account.iban }, name: account.name },
    transactions,
    balances,
    dateFrom,
    dateTo: today,
  });
  return {
    // Ältere Verbindungen haben den identification_hash noch nicht gespeichert
    identificationHash: await kontokennung(account, () => api.accountDetails(account.uid)),
    transactions,
    balances,
    statement: { ...statement, warnings: [...hinweise, ...statement.warnings] },
    vorgemerkt,
    dateFrom,
    source: { filename: `Abruf ${bank} ${today}`, sha256: sha256Of(Buffer.from(JSON.stringify(transactions), "utf8")) },
  };
}

/**
 * Holt und liest ein Konto über Enable Banking. `abgelehnt` nennt, warum Haben aus diesem Abruf für das Konto nichts übernimmt; jeder
 * andere Fehler betrifft die ganze Verbindung und beendet ihren Abruf.
 */
export async function kontoLesen(
  api: EnableBankingClient,
  account: BankConnectionAccount,
  bank: string,
  today: string,
): Promise<GelesenesKonto | { abgelehnt: string }> {
  try {
    return await holenUndLesen(api, account, bank, today);
  } catch (error) {
    if (error instanceof BankError || error instanceof StatementParseError) return { abgelehnt: error.message };
    throw error;
  }
}
