import type { LegacyVatFields } from "./legacy-vat.ts";
import type { BasisPoints, Cents } from "./money.ts";
import { taxRatesOn } from "./tax-rate.ts";

/*
 * Bezüge nach § 13b UStG im Altbestand, für die du als Empfänger die Steuer schuldest: Kennzahlen der Voranmeldung, für die
 * Steuerregeln von sevDesk und die Kategorien von Lexware Office.
 *
 * Lexware Office nennt keine Steuerart, nur die Kategorie der Position. Welche Kennzahlen gelten, sagt allein ihr Name: Die
 * betroffenen Kategorien „enthalten deshalb den Zusatz ‚§ 13b‘“ (https://help.lexware.de/de-form/articles/548238), Nutzer
 * legen keine eigenen an (https://help.lexware.de/de-form/articles/548295), und API und Sicherung nennen ihn beide. Die
 * Kennungen dieser Ausgaben veröffentlicht Lexware nicht (https://developers.lexware.io/docs/, „List of CategoryIds“), und auf
 * dem Konto liegen teils auch Kategorien ohne § 13b.
 */

/*
 * Kz 67 (Vorsteuer daraus) gehört immer dazu: Als Kleinunternehmer lässt sich „Fremdleistungen §13b“ in Lexware Office nicht
 * wählen (https://help.lexware.de/de-form/articles/930554; für die übrigen Kategorien angenommen), und sevDesk führt „ohne
 * Vorsteuerabzug“ als eigene Regel.
 */

/** Sonstige Leistungen eines Unternehmers aus dem übrigen Gemeinschaftsgebiet (§ 13b Abs. 1 UStG), Vordruck USt 1 A */
const EU: Pick<LegacyVatFields, "net" | "tax"> = { net: "46", tax: ["47", "67"] };
/** Andere Leistungen (§ 13b Abs. 2 UStG): Unternehmer im Drittland, Bauleistungen */
const OTHER: Pick<LegacyVatFields, "net" | "tax"> = { net: "84", tax: ["85", "67"] };

export const REVERSE_CHARGE_FIELDS = { eu: EU, other: OTHER };

/**
 * Kategorien der Ausgaben und ihre Kennzahlen laut Lexware: EU https://help.lexware.de/de-form/articles/548215, Drittland
 * https://help.lexware.de/de-form/articles/548216, Bauleistungen https://help.lexware.de/de-form/articles/548214.
 * Kennzahlen im Überblick: https://help.lexware.de/de-form/articles/548036, „Sonderfälle Ausgaben“.
 * Schlüssel ohne Leerzeichen und „§“ (categoryKey).
 */
const LEXWARE_CATEGORIES: Record<string, typeof EU> = {
  fremdleistungen13b: EU,
  beratung13b: EU,
  fortbildung13b: EU,
  lizenzenundkonzessionen13b: EU,
  werbung13b: EU,
  fremdleistungen13bdrittland: OTHER,
  beratung13bdrittland: OTHER,
  fortbildung13bdrittland: OTHER,
  lizenzenundkonzessionen13bdrittland: OTHER,
  werbung13bdrittland: OTHER,
  bauleistungen13b: OTHER,
};

/**
 * Kategorie nach § 13b, auch eine, die Haben nicht kennt: „§13b“, „§ 13b“, auch mit geschütztem Leerzeichen. Als Text, weil
 * die Datenbank dasselbe Muster prüft (lexware-13b.ts in apps/web). Die Leerzeichen stehen einzeln da: `\s` trifft in
 * JavaScript mehr als in PostgreSQL, und der Beleg zählte dann doppelt.
 */
export const LEXWARE_13B_PATTERN = "13[ \\u00a0\\u2009\\u202f]*b";

const PATTERN = new RegExp(LEXWARE_13B_PATTERN, "i");

const categoryKey = (name: string) => name.toLowerCase().replace(/[\s§]/g, "");

/** Der Satz der Position; ohne Satz der Regelsatz am Belegdatum (Annahme: Lexware belegt 19 % vor, zu 2020 sagt die Hilfe nichts) */
function rateOf(rate: BasisPoints, date: string): BasisPoints {
  if (rate !== 0) return rate;
  return taxRatesOn(date).find((entry) => entry.kind === "standard")!.rate;
}

export interface LegacyReverseCharge {
  /** Bemessungsgrundlage: der Betrag der Position */
  net: Cents;
  /** null: eine § 13b-Kategorie, deren Kennzahlen Haben nicht kennt */
  vatFields: LegacyVatFields | null;
}

/** Die § 13b-Positionen eines Eingangsbelegs aus Lexware Office, je Kennzahl und Satz zusammengefasst; sonst leer */
export function lexwareReverseCharge(categories: readonly { name: string; rate: BasisPoints; net: Cents }[], date: string): LegacyReverseCharge[] {
  const groups = new Map<string, LegacyReverseCharge>();
  for (const category of categories) {
    if (!isLexware13b(category.name)) continue;
    const fields = LEXWARE_CATEGORIES[categoryKey(category.name)];
    const vatFields = fields ? { ...fields, rate: rateOf(category.rate, date) } : null;
    const key = vatFields ? `${vatFields.net}/${vatFields.rate}` : "";
    const group = groups.get(key) ?? { net: 0, vatFields };
    group.net += category.net;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Ob der Name eine Kategorie nach § 13b nennt, auch eine, die Haben nicht kennt */
export const isLexware13b = (name: string) => PATTERN.test(name);

/** Namen der § 13b-Kategorien, deren Kennzahlen Haben nicht kennt */
export function unknownLexwareReverseCharge(categories: readonly { name: string }[]): string[] {
  return categories.map((c) => c.name).filter((name) => isLexware13b(name) && !LEXWARE_CATEGORIES[categoryKey(name)]);
}
