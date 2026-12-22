// Nummern und Texte im Verwendungszweck finden, für den Abgleich der Bankumsätze (matching.ts)

/** Nummer oder Text für den Abgleich mit dem Verwendungszweck: ohne Groß- und Kleinschreibung, nur Buchstaben und Ziffern */
export const compact = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Kürzere Bestellnummern stehen zu leicht zufällig im Verwendungszweck */
export const istLangeBestellnummer = (nummer: string) => compact(nummer).length >= 5;

/** Was direkt vor und nach einer Nummer nicht stehen darf, damit sie nicht Teil einer anderen ist */
const NUMMERNGRENZEN = {
  digits: { davor: "[0-9]", danach: "[0-9]" },
  alphanumeric: { davor: "[a-z0-9]", danach: "[a-z0-9]" },
  whole: { davor: "(?:[a-z0-9]|[0-9][-–—/._:])", danach: "(?:[-–—/._:]?[a-z0-9]|\\s{0,3}[-–—/]\\s{0,3}[0-9])" },
} as const;

/** Muster für die Nummer im kleingeschriebenen Text, gleich mit welchen Trennzeichen */
const nummernmuster = (needle: string) => [...needle].join("[^a-z0-9]*");

/**
 * Rechnungsnummer im Verwendungszweck, unabhängig von Leerzeichen und Trennzeichen.
 * Direkt davor und danach darf keine Ziffer stehen, sonst steckte 2026-100 in 2026-1000.
 * Bei Bestellnummern gehören auch angrenzende Buchstaben zur Nummer (AU2026042 ist nicht AU2026042A), mit `whole` auch
 * Teile, die ein Trennzeichen anhängt (4500012345 ist nicht 4500012345-20 oder 4500012345 / 20, der Abruf dieser
 * Rahmenbestellung). Ein Buchstabenkürzel davor zählt nicht dazu: 10023 steht in WC-10023.
 */
export function purposeContainsNumber(purpose: string, number: string, boundary: keyof typeof NUMMERNGRENZEN = "digits"): boolean {
  const needle = compact(number);
  if (needle.length < 3) return false;
  const { davor, danach } = NUMMERNGRENZEN[boundary];
  const pattern = new RegExp(`(?<!${davor})${nummernmuster(needle)}(?!${danach})`);
  return pattern.test(purpose.toLowerCase());
}

/** „Rechnung“, „Rechnungsnummer #“, „Invoice No.“, „RE-“ direkt vor einer Nummer */
const ALS_RECHNUNG = "\\b(?:rechnung[a-zäöüß]*|invoice|inv|re|rg|rnr)[^a-z0-9·]{0,3}(?:(?:nr|nummer|number|no|id)[^a-z0-9·]{1,3})?";

/**
 * Ob der Text die Nummer als Rechnung nennt: mit einem Wort dafür direkt davor oder allein in einem Feld („Zahlung ·
 * 1001 · Danke“). „Bestellung 1001“, „WC-1001“ und „#1001“ meinen eine Bestellung.
 */
export function nenntAlsRechnung(purpose: string, number: string): boolean {
  const nummer = nummernmuster(compact(number));
  return new RegExp(`${ALS_RECHNUNG}${nummer}(?![a-z0-9])|(?:^|·)\\s*${nummer}\\s*(?:·|$)`).test(purpose.toLowerCase());
}
