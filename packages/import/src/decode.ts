/** Steht am Ende des Textes, wenn die Datei mitten in einem Zeichen aus mehreren Bytes aufhört */
export const HALF_CHARACTER = "\uFFFD";

/**
 * null, wenn die Bytes kein UTF-8 sind. Hört die Datei mitten in einem Zeichen auf (#4420), ist sie es trotzdem: Als Windows-1252
 * gelesen stünde sonst in jedem Text „MÃ¼ller“. Ohne einen Umlaut davor kann das letzte Byte auch ein Zeichen aus Windows-1252 sein.
 */
export function decodeUtf8(bytes: Uint8Array): string | null {
  const read = (stream: boolean): string | null => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream });
    } catch {
      return null;
    }
  };
  const complete = read(false);
  if (complete !== null) return complete;
  const start = read(true);
  return start !== null && /\P{ASCII}/u.test(start) ? start + HALF_CHARACTER : null;
}

/**
 * Dekodiert die Bytes eines Kontoauszugs. UTF-8 (mit oder ohne BOM) und UTF-16 mit BOM;
 * alles, was kein gültiges UTF-8 ist, wird als Windows-1252 gelesen (ältere DKB-Exporte).
 */
export function decodeText(bytes: Uint8Array): string {
  const [b0, b1, b2] = bytes;
  if (b0 === 0xef && b1 === 0xbb && b2 === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (b0 === 0xff && b1 === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (b0 === 0xfe && b1 === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  // Windows-1252 ist eine Obermenge von ISO-8859-1 für alle druckbaren Zeichen
  return decodeUtf8(bytes) ?? new TextDecoder("windows-1252").decode(bytes);
}
