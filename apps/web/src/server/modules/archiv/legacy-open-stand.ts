import { datumDeutsch, kalenderjahr, legacyOpenAt, type LegacyOpenAt } from "@haben/core";
import { inArray, sql } from "drizzle-orm";
import { LEGACY_SOURCE } from "../../../lib/altbestand.ts";
import { schema } from "../../db/index.ts";
import { ohneJit } from "../../db/ohne-jit.ts";
import type { LegacyPayment, LegacySource } from "../../db/schema.ts";
import {
  effectiveAmount,
  effectivePayDate,
  effectivePayment,
  effectiveStatus,
  legacyTakeoverCutoff,
  paymentHistoryIssue,
  settledOn,
} from "../auswertungen/index.ts";
import { mocoWriteOffUnclear } from "./moco-abgleich.ts";
import type { ReconciliationCheck } from "./umzug-abgleich.ts";

/** Stichtag für den Stand heute: keine Zahlung liegt danach */
const TODAY_STATE = "9999-12-31";

type OpenVoucher = {
  source: LegacySource;
  date: string;
  gross: number;
  status: string;
  payment: LegacyPayment | null;
  payDate: string | null;
  raw: Record<string, unknown>;
};

/** Was am Stichtag offen war, bei Belegen danach heute; `issue`, wenn sich das nicht sicher sagen lässt */
export function openStateAt(v: OpenVoucher, cutoff: string): LegacyOpenAt {
  const issue = paymentHistoryIssue(v);
  const settled = issue ? settledOn(v) : null;
  const writeOff = mocoWriteOffUnclear(v, cutoff);
  if (writeOff) return writeOff;
  // Am Stichtag war die Rechnung noch eine Forderung; ihr Storno gehört dann in die Bücher von Haben
  if (v.payment?.history === "storno" && v.date <= cutoff && v.payment.cancelledOn! > cutoff)
    return { open: Math.abs(v.gross), paidAfter: 0, issue: "Storno nach dem Stichtag" };
  // Vor dem Stichtag ausgeglichen (oder heute ausgeglichen bei Belegen danach): sicher bezahlt, nichts offen
  if (settled && (settled <= cutoff || v.date > cutoff)) return { open: 0, paidAfter: 0, issue: null };
  if (issue) return { open: Math.abs(v.payment?.openAmount ?? v.gross), paidAfter: 0, issue };
  return legacyOpenAt(v, v.date <= cutoff ? cutoff : TODAY_STATE);
}

/**
 * Übernommene Posten, die nach einem nachgetragenen Zahlungsstand (#2645) am Stichtag nicht mehr voll offen waren, je Jahr des
 * Belegs mit ihren Nummern. Übernehmen lässt sich nur ein voll offener Posten; die Buchung in Haben bleibt trotzdem, wie sie ist.
 * Eine in Haben stornierte Rechnung ist erledigt.
 */
export async function takenOverPaidByYear(): Promise<{ cutoff: string; byYear: Map<number, { source: LegacySource; number: string }[]> }> {
  const v = schema.lexofficeVouchers;
  const { date: cutoff } = await legacyTakeoverCutoff();
  // Ausdrücke über Archivbelege: mit JIT dauerte schon das Kompilieren Sekunden (ohne-jit.ts)
  const rows = await ohneJit((tx) =>
    tx
      .select({
        source: v.source,
        number: v.number,
        lexofficeId: v.lexofficeId,
        date: v.date,
        gross: effectiveAmount("lexoffice_vouchers", "gross"),
        status: effectiveStatus("lexoffice_vouchers"),
        payment: effectivePayment("lexoffice_vouchers"),
        payDate: effectivePayDate("lexoffice_vouchers"),
        raw: v.raw,
      })
      .from(v)
      .where(
        inArray(
          v.id,
          sql`(select voucher_id from legacy_payment_states
          where voucher_id in (select i.lexoffice_voucher_id from invoices i
            where not exists (select 1 from invoices storno where storno.corrects_id = i.id and storno.kind = 'storno' and storno.status = 'final')
          union all select lexoffice_voucher_id from documents))`,
        ),
      )
      .orderBy(v.date, v.number),
  );
  const byYear = new Map<number, { source: LegacySource; number: string }[]>();
  for (const r of rows) {
    const state = openStateAt(r, cutoff);
    if (state.issue || state.open >= Math.abs(r.gross)) continue;
    // Kalenderjahr: Jahre im fremden System
    const year = kalenderjahr(r.date);
    byYear.set(year, [...(byYear.get(year) ?? []), { source: r.source, number: r.number || r.lexofficeId }]);
  }
  return { cutoff, byYear };
}

export function takenOverPaidChecks(year: number, { cutoff, byYear }: Awaited<ReturnType<typeof takenOverPaidByYear>>): ReconciliationCheck[] {
  const items = byYear.get(year) ?? [];
  const numbersOf = (source: LegacySource) =>
    items
      .filter((item) => item.source === source)
      .map((item) => item.number)
      .join(", ");
  return [...new Set(items.map((item) => item.source))].map((source) => ({
    ok: false,
    label: "Kein übernommener Posten schon vor dem Stichtag bezahlt",
    detail: `laut ${LEGACY_SOURCE[source].name} bis ${datumDeutsch(cutoff)} ganz oder teilweise ausgeglichen: ${numbersOf(source)}. Der Posten in Haben bleibt unverändert, bitte prüfen`,
  }));
}
