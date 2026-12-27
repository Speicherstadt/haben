import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { type Db, schema, type Tx } from "../../db/index.ts";

type OpeningBalance = { amount: number; cutoff: string };

/** Verbleibender Anfangsbestand, auch wenn ein späterer Stichtag bereits Monatsumsätze enthält. */
export async function googlePayoutOpening(q: Db | Tx, accountId: string, payoutDate: string): Promise<OpeningBalance | null> {
  const o = schema.bankOpeningBalances;
  const [opening] = await q.select({ amount: o.amount, cutoff: o.cutoff }).from(o).where(eq(o.bankAccountId, accountId)).orderBy(desc(o.createdAt)).limit(1);
  if (!opening || opening.amount <= 0 || payoutDate <= opening.cutoff) return null;

  const p = schema.storePayouts;
  const t = schema.bankTransactions;
  const payouts = await q
    .select({ amount: t.amount, covered: p.covered })
    .from(p)
    .innerJoin(t, eq(t.id, p.payoutTransactionId))
    .where(and(eq(p.store, "googleplay"), eq(t.bankAccountId, accountId), gt(t.bookingDate, opening.cutoff)));
  if (payouts.length === 0) return opening;

  const covered = payouts.flatMap((payout) => payout.covered);
  const references = new Set(covered);
  if (references.size !== covered.length) return null;
  const months = await q
    .select({ amount: t.amount, date: t.bookingDate, reference: t.bankReference })
    .from(t)
    .where(and(eq(t.bankAccountId, accountId), inArray(t.bankReference, [...references])));
  // Externe Importe können dieselbe Referenz mitbringen. Dann ist der verbrauchte Betrag nicht eindeutig.
  if (months.length !== references.size || new Set(months.map((month) => month.reference)).size !== references.size) return null;

  const byReference = new Map(months.map((month) => [month.reference, month]));
  // let: Zieht den Anteil am Anfangsbestand je Auszahlung ab und bricht bei unklarer Zuordnung ab.
  let amount: number = opening.amount;
  for (const payout of payouts) {
    // let: Summiert alle zugeordneten Monate und die nach dem Stichtag in einem Durchgang.
    let monthTotal = 0;
    // let: Führt die Teilsumme nach dem Stichtag im selben Durchgang mit.
    let afterCutoff = 0;
    for (const reference of payout.covered) {
      const month = byReference.get(reference);
      if (!month) return null;
      monthTotal += month.amount;
      if (month.date > opening.cutoff) afterCutoff += month.amount;
    }
    amount -= openingShare(-payout.amount, monthTotal, afterCutoff);
  }
  return amount > 0 ? { amount, cutoff: opening.cutoff } : null;
}

/** Ein Monat bis einschließlich Stichtag steckt bereits im Anfangsbestand. Korrekturen können ihn nicht erhöhen. */
function openingShare(payout: number, monthTotal: number, monthsAfterCutoff: number): number {
  return Math.max(0, payout - Math.min(monthTotal, monthsAfterCutoff));
}

export function googlePayoutFits(monthTotal: number, monthsAfterCutoff: number, payout: number, availableOpening: number): boolean {
  return monthTotal > 0 && (payout === monthTotal || (payout > monthTotal && openingShare(payout, monthTotal, monthsAfterCutoff) <= availableOpening));
}
