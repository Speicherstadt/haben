/**
 * Zeichensatz Standard_E_V2 aller Datenarten: „Einheitliche Elster-Datenschnittstelle XML“, Kap. 2.2, erlaubt in Header und
 * Nutzdaten nur diese Zeichen (ERiC-Dokumentation 45.2.6.0), ebenso Blatt „Zeichensatz“ der Jahresdokumentationen. Die
 * Bilanz (6.9, 6.10) nimmt dazu den weichen Trennstrich an, aber keine Zeilenumbrüche. Typografische Zeichen, die Haben
 * selbst schreibt (Gedankenstrich im Zeitraum, Mittelpunkt im Firmennamen, deutsche Anführungszeichen, geschütztes
 * Leerzeichen vor €), fehlen darin. Meist lehnt schon das Schema sie ab (610301200). Das der ZM schränkt Zeichen nicht ein,
 * dort ist es der formale Fehler „ZeichenNichtImZeichensatz“ (Zusatzinformationen zur Plausibilitätsprüfung, Kap. 5.2);
 * das der Lohnsteuerbescheinigung erlaubt mehr, etwa „·“ und „’“ (DIN 91379).
 */
const UNGUELTIG = /[^\n\r\x20-\x7e\xa1-\xa3\xa5\xa7\xaa-\xac\xae-\xb3\xb5\xb9-\xbb\xbf-\xffŒœŠšŸŽž€]/u;

const ERSATZ: Record<string, string> = {
  "\t": " ",
  "\u00ad": "", // weicher Trennstrich, unsichtbar aus kopiertem Text
  "\u200b": "", // Null-Breite-Leerzeichen, ebenso
  " ": " ", // geschütztes Leerzeichen (formatEuro vor €)
  " ": " ", // schmales geschütztes Leerzeichen
  " ": " ", // schmales Leerzeichen
  "–": "-",
  "—": "-",
  "‑": "-",
  "−": "-",
  "·": "-",
  "•": "-",
  "„": '"',
  "“": '"',
  "”": '"',
  "‚": "'",
  "‘": "'",
  "’": "'",
  "´": "'",
  "…": "...",
};

/**
 * Ersetzt typografische Zeichen durch ihre einfache Form. Zuerst NFC: Ein Umlaut aus Buchstabe und Trema (U+0308), wie ihn
 * macOS beim Kopieren oft liefert, wird so zum einen Zeichen, das der Zeichensatz kennt. `max` ist die Länge laut Schema,
 * gekürzt erst nach dem Ersetzen, weil es die Länge ändert („…“ wird „...“), und ohne Leerzeichen am Ende (Blatt „Formale
 * Fehler“ der Jahresdokumentationen, nachfolgendesBlank).
 */
export function zeichenErsetzen(text: string, max?: number): string {
  const ersetzt = [...text.normalize("NFC")].map((zeichen) => ERSATZ[zeichen] ?? zeichen).join("");
  return max === undefined || ersetzt.length <= max ? ersetzt : ersetzt.slice(0, max).trimEnd();
}

/** Das erste Zeichen außerhalb des Zeichensatzes, sonst undefined */
export function ungueltigesZeichen(text: string): string | undefined {
  return UNGUELTIG.exec(text)?.[0];
}
