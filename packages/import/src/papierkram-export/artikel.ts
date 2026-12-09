import { ITEM_NUMBER_MAX, LINE_DETAIL_MAX } from "@haben/core";
import { parseImportAmount, parseImportTaxRate, parseImportUnit } from "../csv-import/values.ts";
import { normalizeText } from "../text.ts";
import type { PapierkramExportArticleResult } from "./types.ts";
import type { WarenCsvRow } from "./csv.ts";

/*
 * Waren und Dienstleistungen aus dem Papierkram-Jahres-ZIP → Artikelstammdaten. Einheit über parseImportUnit;
 * „1“ und leere Einzelbezeichnung gelten als Stück (Papierkram setzt bei Waren oft „1“).
 */

const DESCRIPTION_MAX = 500;

function unitRaw(value: string): string {
  const trimmed = normalizeText(value);
  if (!trimmed || /^\d+$/.test(trimmed)) return "Stk.";
  return trimmed;
}

/** Eine CSV-Zeile → Artikel; ownUnits = Bezeichnungen eigener Einheiten in Haben */
export function mapPapierkramArticle(row: WarenCsvRow, ownUnits: readonly string[] = []): PapierkramExportArticleResult {
  const description = normalizeText(row.name);
  const label = [row.number, description].filter(Boolean).join(" · ") || "Artikel";
  const fail = (reason: string): PapierkramExportArticleResult => ({ ok: false, label, reason });
  if (!description) return fail("Bezeichnung fehlt");
  if (description.length > DESCRIPTION_MAX) return fail(`Bezeichnung länger als ${DESCRIPTION_MAX} Zeichen`);
  const number = normalizeText(row.number);
  if (number.length > ITEM_NUMBER_MAX) return fail(`Artikelnummer länger als ${ITEM_NUMBER_MAX} Zeichen`);
  const detail = normalizeText(row.detail);
  if (detail.length > LINE_DETAIL_MAX) return fail(`Beschreibung länger als ${LINE_DETAIL_MAX} Zeichen`);
  const unit = parseImportUnit(unitRaw(row.unit), ownUnits);
  if (!unit.ok) return fail(unit.error);
  const rate = parseImportTaxRate(row.taxRate.trim() || "0");
  if (!rate.ok) return fail(rate.error);
  const price = parseImportAmount(row.net, "Netto-Preis");
  if (!price.ok) return fail(price.error);
  if (price.value < 0) return fail("Netto-Preis negativ");
  return {
    ok: true,
    article: {
      number,
      description,
      detail,
      unit: unit.value,
      unitPrice: price.value,
      taxRate: rate.value,
      priceIncludesTax: false,
      note: "",
    },
  };
}

export function mapPapierkramArticles(rows: readonly WarenCsvRow[], ownUnits: readonly string[] = []): PapierkramExportArticleResult[] {
  return rows.map((row) => mapPapierkramArticle(row, ownUnits));
}
