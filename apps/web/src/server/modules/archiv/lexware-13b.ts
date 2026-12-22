import { lexwareReverseCharge, unknownLexwareReverseCharge, type LegacyVatVoucher } from "@haben/core";
import type { LegacyCategoryRow, LegacySource } from "../../db/schema.ts";
import type { ReconciliationCheck } from "./umzug-abgleich.ts";

/*
 * § 13b-Positionen der Eingangsbelege aus Lexware Office im Abgleich (#2706). Die Beträge kommen schon ohne Steuer an
 * (auswertungen/lexware-13b.ts); die Kennzahlen folgen aus der Kategorie je Position (packages/core/src/legacy-13b.ts).
 */

type Beleg = { source: LegacySource; direction: "einnahme" | "ausgabe"; date: string; categories: LegacyCategoryRow[] };

const isPurchase = (v: Beleg) => v.source === "lexoffice" && v.direction === "ausgabe";

/** Je § 13b-Kennzahl eines Belegs eine eigene Ausgabe für `legacyVatByMonth`, neben der Vorsteuer der übrigen Positionen */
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

/** Punkt im Abgleich: Eine § 13b-Kategorie, die Haben nicht kennt, gehört in eine Kennzahl, die nur Lexware Office nennt */
export function lexware13bChecks(rows: Beleg[]): ReconciliationCheck[] {
  const unknown = rows.filter(isPurchase).flatMap((v) => {
    const names = unknownLexwareReverseCharge(v.categories);
    return names.length > 0 ? [names] : [];
  });
  if (unknown.length === 0) return [];
  const names = [...new Set(unknown.flat())].map((name) => `„${name}“`).join(", ");
  const count = `${unknown.length} ${unknown.length === 1 ? "Ausgabe" : "Ausgaben"}`;
  return [{ ok: false, label: "Kennzahlen jeder § 13b-Kategorie erkannt", detail: `${count} unter „Andere Bezüge“: ${names}` }];
}
