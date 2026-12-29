/**
 * Unsichtbare Formatzeichen (Unicode Cf), als Bereiche für JavaScript und SQL: weiches Trennzeichen, Breite null,
 * Schreibrichtung, BOM, Tags. In einer Nummer oder einem Namen aus einer fremden Datei sieht man sie nicht, zwei gleich
 * aussehende Werte wären damit verschieden, und ein Richtungszeichen zeigte die Nummer verkehrt herum.
 */
export const UNSICHTBAR: readonly (readonly [von: number, bis: number])[] = [
  [0xad, 0xad],
  [0x61c, 0x61c],
  [0x180e, 0x180e],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0xfeff, 0xfeff],
  [0xfff9, 0xfffb],
  [0x1bca0, 0x1bca3],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe007f],
];

const ALLE = new RegExp(`[${UNSICHTBAR.map(([von, bis]) => `\\u{${von.toString(16)}}-\\u{${bis.toString(16)}}`).join("")}]+`, "gu");

export const ohneUnsichtbares = (text: string) => text.replace(ALLE, "");
