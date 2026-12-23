import { allocateSplitTax, satzIssues, type ExpenseCategory } from "@haben/core";
import type { schema } from "../../db/index.ts";
import type { LegacyCategoryRow } from "../../db/schema.ts";
import type { Belegposition } from "../belege/index.ts";
import { categoryFor } from "./legacy-kategorie.ts";
import { sevdeskExpenseCategories, sevdeskPositionAccountsOf, type SevdeskAccountCategories } from "./sevdesk-kategorie.ts";

/*
 * Positionen eines übernommenen Ausgabebelegs (#3629): je Position des alten Belegs ihre Kategorie, gleiche Kategorie im selben
 * Satz zusammengefasst. Maßgeblich bleiben Netto und Steuer je Satz (effectiveTaxes); die Steuer eines Satzes verteilt
 * allocateSplitTax nach Netto wie bei jedem aufgeteilten Beleg.
 */

type Line = { category: ExpenseCategory; taxRate: number; net: number; tax: number };

export type PositionedVoucher = Pick<typeof schema.lexofficeVouchers.$inferSelect, "source" | "raw" | "taxes"> & {
  /** effectivePositions */
  positions: LegacyCategoryRow[];
};

const sum = (values: readonly number[]) => values.reduce((s, v) => s + v, 0);

const largestOf = <T extends { net: number }>(lines: readonly T[]) =>
  lines.reduce<T | undefined>((best, line) => (best && Math.abs(best.net) >= Math.abs(line.net) ? best : line), undefined);

/** Positionen mit Betrag und ihrer Kategorie: bei sevDesk aus dem Buchungskonto, sonst aus dem Namen */
function categorizedLines(voucher: PositionedVoucher, known: SevdeskAccountCategories): Line[] {
  const fromAccounts = voucher.source === "sevdesk" ? sevdeskExpenseCategories(voucher.positions, sevdeskPositionAccountsOf(voucher.raw), known) : null;
  return voucher.positions
    .map((p, i) => ({ category: fromAccounts?.[i] ?? categoryFor([p]), taxRate: p.rate, net: p.net, tax: p.tax }))
    .filter((line) => line.net !== 0 || line.tax !== 0);
}

/** Gleiche Kategorie im selben Satz als eine Zeile; hebt sich das Netto auf, fällt sie weg */
function mergedLines(lines: readonly Line[]): Line[] {
  const merged = new Map<string, Line>();
  for (const line of lines) {
    const key = `${line.category}|${line.taxRate}`;
    const known = merged.get(key);
    merged.set(key, known ? { ...known, net: known.net + line.net, tax: known.tax + line.tax } : line);
  }
  return [...merged.values()].filter((line) => line.net !== 0 || line.tax !== 0);
}

/**
 * Netto je Satz genau wie am Beleg: Die Quelle rundet je Position, der Beleg als Ganzes. Bis zu einem Cent je Position trägt den
 * Unterschied die größte Zeile des Satzes; mehr ist keine Rundung und bleibt für satzIssues stehen.
 */
function withRoundingRest(lines: readonly Line[], taxes: PositionedVoucher["taxes"], positions: number): Line[] {
  const rests = new Map(
    taxes.flatMap((t) => {
      const own = lines.filter((line) => line.taxRate === t.rate);
      const rest = t.net - sum(own.map((line) => line.net));
      return rest !== 0 && Math.abs(rest) <= positions ? [[largestOf(own), rest] as const] : [];
    }),
  );
  return lines.map((line) => ({ ...line, net: line.net + (rests.get(line) ?? 0) }));
}

const asPositions = (lines: readonly Line[]): Belegposition[] =>
  [...lines]
    .sort((a, b) => b.taxRate - a.taxRate)
    .map(({ category, taxRate, net, tax }, i) => ({ position: i + 1, category, ownAccountId: null, taxRate, net, tax, description: "", originalNet: null }));

/**
 * Positionen für die Übernahme. `mismatch`: Der alte Beleg hat mehrere Kategorien, ihre Beträge ergeben aber nicht Netto und
 * Satz des Belegs, oder Plus und Minus stehen im selben Satz. Dann gilt überall die Kategorie der größten Position. Bei EÜR
 * zöge das womöglich zu viel ab und wäre mit dem Übernehmen gesperrt; dort hält blockerFor den Beleg vorher an.
 */
export function takeoverPositions(voucher: PositionedVoucher, known: SevdeskAccountCategories): { positions: Belegposition[]; mismatch: boolean } {
  const amounts = voucher.taxes.map((t) => ({ taxRate: t.rate, net: t.net, tax: t.tax }));
  const lines = categorizedLines(voucher, known);
  const single = asPositions(amounts.map((a) => ({ ...a, category: largestOf(lines)?.category ?? "sonstiges" })));
  if (new Set(lines.map((line) => line.category)).size <= 1) return { positions: single, mismatch: false };
  const merged = withRoundingRest(mergedLines(lines), voucher.taxes, lines.length);
  // Steuer ohne Netto ginge beim Verteilen nach Netto auf andere Kategorien über
  if (merged.some((line) => line.net === 0)) return { positions: single, mismatch: true };
  const allocated = allocateSplitTax(merged, amounts).map((line) => ({ category: line.category, taxRate: line.taxRate, net: line.net, tax: line.tax }));
  return satzIssues(allocated, amounts).length > 0 ? { positions: single, mismatch: true } : { positions: asPositions(allocated), mismatch: false };
}
