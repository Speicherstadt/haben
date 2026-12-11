import type { ExpenseCategory } from "@haben/core";
import type { LegacyCategoryRow } from "../../db/schema.ts";

/** Kategorie aus Lexoffice grob auf die Ausgabenkategorie von Haben abbilden; sie zählt nur für die EÜR-Aufteilung */
const CATEGORY_HINTS: [RegExp, ExpenseCategory][] = [
  [/bewirtung/i, "bewirtung"],
  // Nur abziehbare Geschenke; „Geschenke über 50 €“ bzw. „nicht abzugsfähig“ sind nicht abziehbar (#2474)
  [/^(?!.*(über|nicht abz)).*geschenk/i, "geschenke"],
  [/geschenk/i, "geschenkeNichtAbziehbar"],
  [/software|lizenz/i, "software"],
  [/hosting|server|cloud|edv|it-/i, "edv"],
  [/hardware|gwg|geringwertig/i, "hardware"],
  [/telefon|mobilfunk/i, "telefon"],
  [/internet/i, "internet"],
  [/büro|buero/i, "buero"],
  [/literatur|zeitschrift|bücher/i, "literatur"],
  [/fortbildung|seminar|weiterbildung/i, "fortbildung"],
  [/übernachtung|hotel/i, "uebernachtung"],
  [/reise|fahrt|bahn|taxi/i, "fahrtkosten"],
  [/porto|versand/i, "porto"],
  [/werbung|marketing/i, "werbung"],
  [/buchführung|buchhaltung|steuerberat/i, "buchfuehrung"],
  [/beratung|rechts/i, "beratung"],
  [/wareneingang|wareneinkauf|handelsware|\bwaren\b/i, "wareneinkauf"],
  [/fremdleistung|subunternehm/i, "fremdleistung"],
  [/kontoführung|gebühr|nebenkosten des geldverkehrs/i, "geldverkehr"],
  [/versicherung/i, "versicherung"],
  [/beitr/i, "beitraege"],
];

export function categoryFor(categories: LegacyCategoryRow[]): ExpenseCategory {
  const names = categories.map((c) => c.name).join(" ");
  return CATEGORY_HINTS.find(([pattern]) => pattern.test(names))?.[1] ?? "sonstiges";
}
