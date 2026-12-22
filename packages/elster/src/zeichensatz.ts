/**
 * Zeichensatz Standard_E_V2 aller Datenarten: „Einheitliche Elster-Datenschnittstelle XML“, Kap. 2.2, erlaubt in Header und
 * Nutzdaten nur diese Zeichen (ERiC-Dokumentation 45.2.6.0), ebenso StringZUBaseSType in den Schemas und Blatt „Zeichensatz“
 * der Jahresdokumentationen. Die Bilanz (6.9, 6.10) nimmt dazu den weichen Trennstrich an, aber keine Zeilenumbrüche.
 * Typografische Zeichen, die Haben selbst schreibt (Gedankenstrich im Zeitraum, Mittelpunkt im Firmennamen, deutsche
 * Anführungszeichen, geschütztes Leerzeichen vor €), fehlen darin; ERiC lehnt das XML dann beim Validieren ab (610301200).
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
 * gekürzt erst nach dem Ersetzen, weil es die Länge ändert („…“ wird „...“).
 */
export function zeichenErsetzen(text: string, max?: number): string {
  return [...text.normalize("NFC")]
    .map((zeichen) => ERSATZ[zeichen] ?? zeichen)
    .join("")
    .slice(0, max);
}

/** Das erste Zeichen außerhalb des Zeichensatzes, sonst undefined */
export function ungueltigesZeichen(text: string): string | undefined {
  return UNGUELTIG.exec(text)?.[0];
}
