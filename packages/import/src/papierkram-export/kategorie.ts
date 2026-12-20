import type { LegacyAccountKind } from "@haben/core";

/*
 * Einordnung eines Belegs aus Belege.csv nach der Spalte „Kategorien“ (#3023). Papierkram führt dort neben den Ausgaben
 * auch Erlöse ohne Rechnung (Provisionen, Zinserträge), Zahlungen und Erstattungen des Finanzamts, Privates und
 * Umbuchungen; der Export nennt dazu nur den Namen der Kategorie, keine Kontonummer. Die Namen sind die der
 * Standardkategorien von Papierkram, belegt in den Exporten aus #3023; eigene Kategorien kann man dort frei benennen.
 * Deshalb gilt eine Einordnung nur, wenn der Name sie eindeutig nennt, und alles andere bleibt Ausgabe wie bisher.
 */

/** Erlös, oder die Kontoart wie bei sevDesk (legacy-kontoart.ts): weder Einnahme noch Ausgabe; null = Ausgabe */
export type PapierkramCategoryKind = "erloes" | LegacyAccountKind;

/** Kosten, auch wenn der Name Zinsen, ein Darlehen oder Privates nennt; Vorsteuer ist keine Zahlung an das Finanzamt */
const KOSTEN = /aufwand|aufwend|kosten|gebühr|gebuehr|schmälerung|schmaelerung|vorsteuer|lohn|gehalt/i;

const ARTEN: [RegExp, PapierkramCategoryKind][] = [
  // Für das Einzelunternehmen Ausgabe (§ 4 Abs. 5b EStG, legacy-einordnung.ts), für GmbH und UG Steuer vom Einkommen
  [/gewerbesteuer|körperschaftsteuer|koerperschaftsteuer/i, "ertragsteuern"],
  [/sondervorauszahlung/i, "sondervorauszahlung"],
  [/umsatzsteuer/i, "umsatzsteuer"],
  // Zinsabschlag- und Kapitalertragsteuer werden auf die Einkommensteuer angerechnet (§ 36 Abs. 2 Nr. 2 EStG, § 12 Nr. 3 EStG)
  [/privat|einkommensteuer|kirchensteuer|zinsabschlag|kapitalertragsteuer/i, "privat"],
  [/geldtransit/i, "geldtransit"],
  [/^(?!.*zins).*(darlehen|tilgung)/i, "darlehen"],
  [/^(?!.*steuer).*(erlös|erloes|einnahme|ertrag|erträge|ertraege)/i, "erloes"],
];

function artOf(category: string): PapierkramCategoryKind | null {
  if (KOSTEN.test(category)) return null;
  return ARTEN.find(([pattern]) => pattern.test(category))?.[1] ?? null;
}

/**
 * Art der Spalte „Kategorien“ eines Belegs. Mehrere Kategorien stehen dort mit Komma getrennt, ohne Betrag je Kategorie:
 * Eine Art gilt nur, wenn jede sie ergibt. Ein Komma im Namen einer Kategorie („Zeitschriften, Bücher“) ändert daran nichts.
 */
export function papierkramCategoryKind(categories: string): PapierkramCategoryKind | null {
  const arten = categories
    .split(",")
    .map((category) => category.trim())
    .filter((category) => category !== "")
    .map(artOf);
  const first = arten[0] ?? null;
  return arten.every((art) => art === first) ? first : null;
}

/** Kontoart für die Einordnung zur Laufzeit (legacyNeutralKind); ein Erlös ist Einnahme, keine Kontoart */
export function papierkramCategoryAccountKind(categories: string): LegacyAccountKind | null {
  const art = papierkramCategoryKind(categories);
  return art === "erloes" ? null : art;
}
