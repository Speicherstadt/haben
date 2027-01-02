import type { Cents } from "@haben/core";
import type { ParsedStatement } from "@haben/import";
import { and, eq, gt, isNotNull, ne, or } from "drizzle-orm";
import { schema, type Tx } from "../../db/index.ts";
import { FORMAT_VON_HAND } from "./von-hand.ts";

/*
 * Beim ersten Import eines Kontos gibt es keinen Endsaldo davor, an dem sich fehlende Umsätze zeigen (statementContinuity).
 * Ob die Datei vollständig ist (GoBD vom 28.11.2019, Rz. 36 und 40), kann dann nur ein Vergleich mit der Bank sagen; die
 * Meldung nach dem Import nennt dafür die Eckdaten (#4420).
 */

export type ErsterImport = {
  anzahl: number;
  /** Erster und letzter Buchungstag; der Zeitraum im Kopf der Datei bliebe auch bei fehlenden Umsätzen gleich */
  von: string;
  bis: string;
  summe: Cents;
  /** Endsaldo aus der Datei und der Stand davor, aus Endsaldo und Umsätzen berechnet; null, wenn die Datei keinen nennt oder er nicht zu den Umsätzen passt */
  salden: { davor: Cents; danach: Cents } | null;
};

/** Hat das Konto schon einen Import mit Umsätzen oder Endsaldo? Umsätze von Hand sagen nichts über die übrigen und zählen nicht */
export async function hatImport(tx: Tx, kontoId: string): Promise<boolean> {
  const i = schema.bankImports;
  const rows = await tx
    .select({ id: i.id })
    .from(i)
    .where(and(eq(i.bankAccountId, kontoId), ne(i.format, FORMAT_VON_HAND), or(gt(i.added, 0), isNotNull(i.closingBalance))))
    .limit(1);
  return rows.length > 0;
}

/** Eckdaten der übernommenen Umsätze; null bei einem leeren Auszug */
export function eckdaten({ transactions, closingBalance }: ParsedStatement): ErsterImport | null {
  const tage = transactions.map((t) => t.bookingDate).toSorted();
  const [von, bis] = [tage[0], tage.at(-1)];
  if (!von || !bis) return null;
  const summe = transactions.reduce((acc, t) => acc + t.amount, 0);
  const salden = closingBalance === undefined ? null : { davor: closingBalance - summe, danach: closingBalance };
  return { anzahl: transactions.length, von, bis, summe, salden };
}
