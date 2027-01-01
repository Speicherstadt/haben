import { type GepruefteDatei, type HochgeladeneDatei, pdfOderBildProblem, pdfOderBildPruefen } from "../../datei-pruefen.ts";
import type { FileProblem } from "../../grenzen.ts";
import { BankError } from "./bank-error.ts";

export type BankDatei = HochgeladeneDatei;

const BANK_TYPEN = ["pdf", "jpeg", "png"] as const;

/** Was gegen die hochgeladene Datei spricht, am Inhalt geprüft; null, wenn Größe und Typ passen */
export const dateiProblem = (file: BankDatei, art: "Kontoauszug" | "Beleg"): FileProblem | null => pdfOderBildProblem(file, { art, typen: BANK_TYPEN });

/** Hochgeladener Kontoauszug oder Beleg einer Kassenzeile */
export const dateiPruefen = (file: BankDatei, art: "Kontoauszug" | "Beleg"): GepruefteDatei =>
  pdfOderBildPruefen(file, { art, typen: BANK_TYPEN, fehler: (meldung) => new BankError(meldung) });
