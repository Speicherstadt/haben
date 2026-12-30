/**
 * Unsichtbare Zeichen als Bereiche für JavaScript und SQL: was Unicode als Default_Ignorable_Code_Point führt (weiches
 * Trennzeichen, Breite null, Schreibrichtung, BOM, Variantenwähler, Hangul-Füllzeichen, Tags), dazu die Zeichen der
 * Zwischenzeilen-Anmerkung, das leere Braillezeichen und die Steuerzeichen (Cc) außer dem Leerraum von `\s`. In einer Nummer oder einem Namen aus einer fremden Datei sieht man sie nicht, zwei gleich
 * aussehende Werte wären damit verschieden, und ein Richtungszeichen zeigte die Nummer verkehrt herum.
 */
export const UNSICHTBAR: readonly (readonly [von: number, bis: number])[] = [
  [0x01, 0x08],
  [0x0e, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffb],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
];

const ALLE = new RegExp(`[${UNSICHTBAR.map(([von, bis]) => `\\u{${von.toString(16)}}-\\u{${bis.toString(16)}}`).join("")}]+`, "gu");

export const ohneUnsichtbares = (text: string) => text.replace(ALLE, "");
