import { addDays } from "@haben/core";
import type { ParsedStatement } from "@haben/import";
import { and, eq, isNotNull, min } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";

export type AbrufAusgelassen = { anzahl: number; von: string; bis: string; stichtag: string; zuordnungBestaetigung?: string };
export type DateiStichtagModus = "ueberspringen" | "trotzdem";

export async function stichtagAmKonto(tx: Tx, kontoId: string): Promise<string | null> {
  const { importSources } = schema;
  const [quelle] = await tx
    .select({ stichtag: min(importSources.cutoverDate) })
    .from(importSources)
    .where(and(eq(importSources.bankAccountId, kontoId), isNotNull(importSources.cutoverDate)));
  return quelle?.stichtag ?? null;
}

/** Ein gestrichener Teil des Auszugs darf für Folgeabrufe weder als Datei-Zeitraum noch als Endsaldo zählen. */
export function dateiVorAbruf(original: ParsedStatement, stichtag: string) {
  const nachStichtag = original.transactions.filter((row) => row.bookingDate >= stichtag);
  const endeImAbruf = Boolean((original.periodTo && original.periodTo >= stichtag) || (original.statedBalance && original.statedBalance.date >= stichtag));
  if (!nachStichtag.length && !endeImAbruf) return null;

  const tage = nachStichtag.map((row) => row.bookingDate).sort();
  const abrufAusgelassen = tage.length ? { anzahl: tage.length, von: tage[0]!, bis: tage.at(-1)!, stichtag } : undefined;
  const transactions = original.transactions.filter((row) => row.bookingDate < stichtag);
  const [erster] = transactions.map((row) => row.bookingDate).sort();
  const periodFrom = original.periodFrom && original.periodFrom < stichtag ? original.periodFrom : erster;
  const periodTo = original.periodTo && original.periodTo >= stichtag ? addDays(stichtag, -1) : original.periodTo;
  const statement: ParsedStatement = {
    ...original,
    transactions,
    periodFrom,
    periodTo,
    openingBalance: periodFrom === original.periodFrom ? original.openingBalance : undefined,
    closingBalance: undefined,
    statedBalance: undefined,
  };
  return { statement, abrufAusgelassen };
}
