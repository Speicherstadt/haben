import { isLexwareReverseCharge, lexwareReverseCharge, unknownLexwareReverseCharge, type LegacyVatVoucher } from "@haben/core";
import { sql } from "drizzle-orm";
import type { LegacyCategoryRow, LegacySource } from "../../db/schema.ts";
import type { ReconciliationCheck } from "./umzug-abgleich.ts";

/*
 * Positionen nach § 13b und innergemeinschaftliche Erwerbe der Eingangsbelege aus Lexware Office im Abgleich (#2706). Die
 * Beträge kommen schon ohne Steuer an (auswertungen/lexware-13b.ts); die Kennzahlen folgen aus Kategorie und Satz je Position
 * (packages/core/src/legacy-13b.ts).
 */

type Beleg = { source: LegacySource; direction: "einnahme" | "ausgabe"; date: string; categories: LegacyCategoryRow[] };

const isPurchase = (v: Beleg) => v.source === "lexoffice" && v.direction === "ausgabe";

/** Je Kennzahl nach § 13b oder Erwerb eines Belegs eine eigene Ausgabe für `legacyVatByMonth`, neben der Vorsteuer der übrigen Positionen */
export function lexware13bVouchers(v: Beleg): LegacyVatVoucher[] {
  if (!isPurchase(v)) return [];
  return lexwareReverseCharge(v.categories, v.date).map(({ net, vatFields }) => ({
    direction: "ausgabe",
    date: v.date,
    net,
    tax: 0,
    gross: net,
    taxes: [{ rate: 0, net, tax: 0 }],
    payments: [],
    vatFields,
  }));
}

/**
 * Kategorien, die Lexware Office selbst mit `reverseCharge: true` führt. Das Merkmal steht nur in der Sicherung aus der
 * Web-Oberfläche und ist nicht dokumentiert; gesehen ist nur `false` bei Kategorien ohne § 13b
 * (packages/import/test-fixtures/lexoffice-web). Darum warnt es nur und ordnet nichts zu.
 */
export const LEXWARE_REVERSE_CHARGE_FLAG = sql<
  (string | null)[]
>`jsonb_path_query_array(lexoffice_vouchers.raw, '$.web.details.bookkeepingVoucherItems[*].* ? (@.reverseCharge == true).name')`;

/** „2 Ausgaben <wo>: „A“, „B““, je Beleg die Namen der Kategorien; ohne Namen nichts */
function named(vouchers: string[][], where: string): string[] {
  const hits = vouchers.filter((names) => names.length > 0);
  if (hits.length === 0) return [];
  const names = [...new Set(hits.flat())].map((name) => `„${name}“`).join(", ");
  return [`${hits.length} ${hits.length === 1 ? "Ausgabe" : "Ausgaben"} ${where}: ${names}`];
}

/** Punkt im Abgleich: § 13b und Erwerbe, deren Kennzahlen Haben nicht kennt; die richtige nennt nur Lexware Office */
export function lexware13bChecks(rows: (Beleg & { reverseCharge: (string | null)[] })[]): ReconciliationCheck[] {
  const purchases = rows.filter(isPurchase);
  const details = [
    ...named(
      purchases.map((v) => unknownLexwareReverseCharge(v.categories, v.date)),
      "unter „Andere Bezüge“",
    ),
    ...named(
      purchases.map((v) => v.categories.map((c) => c.name).filter((name) => v.reverseCharge.includes(name) && !isLexwareReverseCharge(name))),
      "wie normale Eingangsbelege gerechnet, in Lexware Office aber als Reverse Charge geführt",
    ),
  ];
  return details.length > 0 ? [{ ok: false, label: "Kennzahlen für § 13b und innergemeinschaftlichen Erwerb erkannt", detail: details.join("; ") }] : [];
}
