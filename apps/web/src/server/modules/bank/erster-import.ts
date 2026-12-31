import type { Cents } from "@haben/core";
import type { ParsedStatement } from "@haben/import";
import { and, eq } from "drizzle-orm";
import { echterImport } from "../../db/bank-open.ts";
import { schema, type Tx } from "../../db/index.ts";

/*
 * Beim ersten Import eines Kontos gibt es keinen Endsaldo davor, an dem sich fehlende Umsätze zeigen (statementContinuity).
 * Ob die Datei vollständig ist (GoBD vom 28.11.2019, Rz. 36 und 40), kann dann nur ein Vergleich mit der Bank sagen; die
 * Meldung nach dem Import nennt dafür die Eckdaten (#4420).
 */

export type ErsterImport = {
  anzahl: number;
  von: string;
  bis: string;
  summe: Cents;
  /** Endsaldo aus der Datei und der Stand davor, aus Endsaldo und Umsätzen berechnet; null, wenn die Datei keinen nennt */
  salden: { davor: Cents; danach: Cents } | null;
};

/** Hat das Konto schon einen Import mit Inhalt? */
export async function hatImport(tx: Tx, kontoId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: schema.bankImports.id })
    .from(schema.bankImports)
    .where(and(eq(schema.bankImports.bankAccountId, kontoId), echterImport))
    .limit(1);
  return rows.length > 0;
}

/** Eckdaten der übernommenen Umsätze; null bei einem leeren Auszug */
export function eckdaten({ transactions, periodFrom, periodTo, closingBalance }: ParsedStatement): ErsterImport | null {
  if (transactions.length === 0 || !periodFrom || !periodTo) return null;
  const summe = transactions.reduce((acc, t) => acc + t.amount, 0);
  const salden = closingBalance === undefined ? null : { davor: closingBalance - summe, danach: closingBalance };
  return { anzahl: transactions.length, von: periodFrom, bis: periodTo, summe, salden };
}
