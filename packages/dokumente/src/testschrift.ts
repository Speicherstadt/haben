import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Schrift für Tests eigener Schriften (#1376), die Haben nicht schon mitbringt: IBM Plex Sans mit anderem Namen. Die Namen
 * haben dieselbe Länge, damit sich kein Versatz in der Tabelle „name“ ändert; Prüfsummen der Tabellen prüft Typst nicht.
 */

export const TESTSCHRIFT_FAMILIE = "Testschrift A";

const ERSATZ: [string, string][] = [
  ["IBM Plex Sans", TESTSCHRIFT_FAMILIE],
  ["IBMPlexSans", "Testschrift"],
];

function ersetzen(bytes: Uint8Array, von: Uint8Array, nach: Uint8Array) {
  for (let i = bytes.indexOf(von[0]!); i >= 0 && i <= bytes.length - von.length; i = bytes.indexOf(von[0]!, i + 1)) {
    if (von.every((b, k) => bytes[i + k] === b)) bytes.set(nach, i);
  }
}

const utf16be = (text: string) => new Uint8Array([...text].flatMap((c) => [0, c.charCodeAt(0)]));

/** Schnitt aus den mitgelieferten Dateien (Regular, SemiBold, …); mit fsType etwa 2 oder 0x0200, um Verbot und Einschränkung des Einbettens zu prüfen */
export function testschrift({ schnitt = "Regular", fsType }: { schnitt?: string; fsType?: number } = {}): Uint8Array {
  const bytes = new Uint8Array(readFileSync(join(PACKAGE_DIR, "fonts", `IBMPlexSans-${schnitt}.ttf`)));
  for (const [von, nach] of ERSATZ) {
    ersetzen(bytes, utf16be(von), utf16be(nach));
    ersetzen(bytes, new TextEncoder().encode(von), new TextEncoder().encode(nach));
  }
  if (fsType !== undefined) {
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < view.getUint16(4); i++) {
      const record = 12 + i * 16;
      if (String.fromCharCode(...bytes.subarray(record, record + 4)) === "OS/2") view.setUint16(view.getUint32(record + 8) + 8, fsType);
    }
  }
  return bytes;
}
