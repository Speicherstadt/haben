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

/** Muster für die Nummer (`needle` aus `compact`), wo sie nicht Teil einer anderen ist */
function eigeneNummer(needle: string, { davor, danach }: { davor: string; danach: string }): string {
  return `(?<!${davor})${nummernmuster(needle)}(?!${danach})`;
}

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
  return new RegExp(eigeneNummer(needle, NUMMERNGRENZEN[boundary])).test(purpose.toLowerCase());
}

/** „Nr.“, „Nummer:“, „No.“ zwischen dem Wort und seiner Nummer */
const NR = "[^a-z0-9·]{0,3}(?:(?:nr|nummer|number|no|id)[^a-z0-9·]{1,3})?";
/** „Rechnung“, „Schlussrechnung Nr.“, „Rechnungsnummer #“, „Invoice No.“, „RE-“ direkt vor einer Nummer, aber nicht „Abrechnung“ */
const ALS_RECHNUNG = `(?:(?<!ab|be)rechnung(?:snummer|snr|s-nr|en)?|\\b(?:invoice|inv|re|rg|rnr))${NR}`;

/**
 * Wörter und Kürzel direkt vor einer Nummer, die etwas anderes als eine Rechnung nennen: „Angebot“, „Auftrags-Nr.“,
 * „Kd.-Nr.“, „AN-“. Unbekannte Wörter zählen nicht dazu; „Dauerauftrag“ nennt die Art der Zahlung, keinen Auftrag.
 */
const ALS_ANDERES = new RegExp(
  `(?:angebot|bestell(?:ung)?|lieferschein|vertrag|(?<![a-zäöüß])(?:kostenvoranschlag|auftrag|auftragsbest(?:ä|ae)tigung|projekt|kunden?|kd|best|an|ab|ls|po|quote|offer|order|contract|customer))s?${NR}$`,
);
/** Buchstaben, die mit Binde- oder Unterstrich an der Nummer hängen: „WC-“. Ein Schrägstrich trennt eher zwei Angaben */
const ANGEHAENGT = /[a-zäöüß][-–—_]$/;
const RECHNUNG_ANGEHAENGT = new RegExp(`(?:${ALS_RECHNUNG}|(?<![a-zäöüß])(?:rechn?|nr|no)[-–—_])$`);
/** So viele Zeichen vor der Nummer sieht sich `nenntRechnungsnummer` an, mehr als das längste Wort samt „Nummer“ */
const BLICK_ZURUECK = 40;

/**
 * Ob der Text die Rechnungsnummer nennt, ohne dass sie dort zu etwas anderem gehört: AN-2026-001 ist das Angebot, nicht
 * die Rechnung 2026-001, RE-2026-001 meint die Rechnung. Ein angehängtes Kürzel zählt immer, ein Wort davor nur bei einer
 * Nummer ohne Buchstaben: „Auftrag RE-1001“ nennt trotzdem die Rechnung. Eine passende Stelle im Text reicht.
 */
export function nenntRechnungsnummer(purpose: string, number: string): boolean {
  const text = purpose.toLowerCase();
  const stellen = text.matchAll(new RegExp(eigeneNummer(compact(number), NUMMERNGRENZEN.alphanumeric), "g"));
  const nurZiffern = !/[a-z]/i.test(number);
  return [...stellen].some(({ index }) => {
    const davor = text.slice(Math.max(0, index - BLICK_ZURUECK), index);
    if (nurZiffern && ALS_ANDERES.test(davor)) return false;
    return !ANGEHAENGT.test(davor) || RECHNUNG_ANGEHAENGT.test(davor);
  });
}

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
