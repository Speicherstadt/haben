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

/** „Nr.“, „Nummer:“, „No.“ zwischen dem Wort und seiner Nummer */
const NR = "[^a-z0-9·]{0,3}(?:(?:nr|nummer|number|no|id)[^a-z0-9·]{1,3})?";
/** „Rechnung“, „Schlussrechnung Nr.“, „Rechnungsnummer #“, „Invoice No.“, „RE-“ direkt vor einer Nummer, aber nicht „Abrechnung“ */
const ALS_RECHNUNG = `(?:(?<!ab|be)rechnung(?:snummer|snr|s-nr|en)?|\\b(?:invoice|inv|re|rg|rnr))${NR}`;
const woertlich = (nummer: string) => nummer.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Ob der Text eine Nummer nur aus Ziffern als Rechnung nennt: mit einem Wort dafür direkt davor oder allein in einem Feld
 * („Zahlung · 1001 · Danke“). „Bestellung 1001“, „WC-1001“ und „#1001“ meinen eine Bestellung. Hat die Nummer
 * Trennzeichen („2026-001“), reicht sie genau so geschrieben auch am Anfang eines Feldes („2026-001 Webdesign“); mitten
 * im Text kann sie zu allem gehören („Angebot AN-2026-001“, „Kundennummer 2026-001“).
 */
export function nenntAlsRechnung(purpose: string, number: string): boolean {
  const text = purpose.toLowerCase();
  const nummer = nummernmuster(compact(number));
  if (new RegExp(`${ALS_RECHNUNG}${nummer}(?![a-z0-9])|(?:^|·)\\s*${nummer}\\s*(?:·|$)`).test(text)) return true;
  return /\d\D+\d/.test(number) && new RegExp(`(?:^|·)\\s*${woertlich(number.trim())}(?!${NUMMERNGRENZEN.whole.danach})`).test(text);
}

/** Was hinter „Rechnung“ wie eine Nummer aussieht („A-117“, „2026-0012“), mit einer Währung dahinter */
const GENANNTE_RECHNUNG = new RegExp(`${ALS_RECHNUNG}((?:(?<![a-z])[a-z]{1,6}[-/._]?)?\\d[a-z0-9]*(?:[-/._,][a-z0-9]+)*)(\\s{0,3}(?:€|eur))?`, "g");
/** Datum, Monat, Quartal, Woche, Jahr oder Betrag: „05.10.2026“, „10/2026“, „Q4/2026“, „okt.2026“, „595,00“ */
const KEINE_NUMMER =
  /^(?:\d{1,2}[-/.]\d{1,2}(?:[-/.](?:20)?\d\d)?|\d{1,2}[-/.]20\d\d|20\d\d(?:[-/.]\d{1,2}){0,2}|(?:q[1-4]|kw\d{1,2}|[a-z]+)[-/.]?(?:20\d\d)?|[\d.]+[.,]\d\d)$/;

const ziffern = (nummer: string) => nummer.replace(/\D/g, "");
/** Ziffernblöcke ohne führende Nullen: 2026-001 und 2026-1 sind dieselbe Nummer */
const bloecke = (nummer: string) => (nummer.match(/\d+/g) ?? []).map((block) => block.replace(/^0+(?=\d)/, ""));

/** Ob `genannt` die Nummer sein kann, auch ohne ihr Kürzel oder ihren Anfang: „2026-0031“ und „31“ für RE-2026-0031 */
function kannMeinen(genannt: string, nummer: string): boolean {
  const teile = bloecke(genannt);
  return ziffern(nummer).endsWith(ziffern(genannt)) || bloecke(nummer).slice(-teile.length).join("-") === teile.join("-");
}

/**
 * Ob der Text ausdrücklich eine andere Rechnung nennt („Rechnung A-117“) und die mit `number` nicht. Haben muss die
 * andere nicht kennen. Im Zweifel nein: Kürzel fehlen oft („Rechnung 2026-0031“), und manche nennen dort die
 * Bestellnummer (`weitere` Nummern dieser Rechnung), einen Monat oder den Betrag.
 */
export function nenntAndereRechnung(purpose: string, number: string, weitere: readonly string[] = []): boolean {
  if (purposeContainsNumber(purpose, number, "alphanumeric")) return false;
  return [...purpose.toLowerCase().matchAll(GENANNTE_RECHNUNG)].some(
    ([, genannt = "", waehrung]) =>
      !waehrung && compact(genannt).length >= 3 && !KEINE_NUMMER.test(genannt) && ![number, ...weitere].some((nummer) => kannMeinen(genannt, nummer)),
  );
}
