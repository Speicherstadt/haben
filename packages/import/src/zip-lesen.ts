import { inflateRawSync } from "node:zlib";
import { strFromU8, type UnzipFileInfo } from "fflate";

/*
 * ZIP lesen (PKWARE APPNOTE 6.3.10) mit denselben Regeln wie `unzipSync` von fflate, aber mit fester Grenze je Eintrag:
 * fflate legt den Puffer zwar in der Größe an, die das Inhaltsverzeichnis nennt, entpackt aber darüber hinaus weiter und
 * verwirft den Rest. Eine gelogene Größe umginge so jede Grenze an der Rechenzeit. zlib bricht an der genannten Größe ab.
 */

/** Zahlen mit dem kleinsten Byte zuerst; hinter dem Ende der Datei stehen Nullen, wie bei fflate */
const u16 = (d: Uint8Array, at: number) => (d[at] ?? 0) + (d[at + 1] ?? 0) * 2 ** 8;
const u32 = (d: Uint8Array, at: number) => u16(d, at) + u16(d, at + 2) * 2 ** 16;
const u64 = (d: Uint8Array, at: number) => u32(d, at) + u32(d, at + 4) * 2 ** 32;

const ZIP64 = 0xffffffff;

/** Das Ende des Inhaltsverzeichnisses steht vor einem Kommentar von höchstens 65.535 Zeichen */
function verzeichnis(d: Uint8Array): { anzahl: number; start: number } {
  // let: Suche vom Ende der Datei rückwärts, bis die Kennung passt
  for (let ende = d.length - 22; ende >= Math.max(0, d.length - 22 - 65_535); ende--) {
    if (u32(d, ende) !== 0x06054b50) continue;
    const zip64 = u32(d, ende - 20) === 0x07064b50 ? u64(d, ende - 12) : null;
    if (zip64 !== null && u32(d, zip64) === 0x06064b50) return { anzahl: u64(d, zip64 + 32), start: u64(d, zip64 + 48) };
    return { anzahl: u16(d, ende + 8), start: u32(d, ende + 16) };
  }
  throw new Error("Kein ZIP");
}

/** Größen und Ort über 4 GiB stehen im Zusatzfeld 1, nur die übergelaufenen und in dieser Reihenfolge (4.5.3) */
function zip64Werte(d: Uint8Array, von: number, bis: number, werte: number[]): number[] {
  if (!werte.includes(ZIP64)) return werte;
  // let: Beginn des nächsten Zusatzfelds; er folgt aus der Länge des vorigen
  for (let at = von; at + 4 < bis; at += 4 + u16(d, at + 2)) {
    if (u16(d, at) !== 1) continue;
    return werte.map((wert, i) => (wert === ZIP64 ? u64(d, at + 4 + 8 * werte.slice(0, i).filter((w) => w === ZIP64).length) : wert));
  }
  return werte;
}

function entpacke(gepackt: Uint8Array, { compression, originalSize }: UnzipFileInfo): Uint8Array {
  if (compression === 0) {
    // Ungepackt sind beide Größen gleich (4.4.8, 4.4.9)
    if (gepackt.length !== originalSize) throw new Error("Die Größe des Eintrags stimmt nicht");
    return gepackt.slice();
  }
  if (compression !== 8) throw new Error(`Unbekannte Kompression ${compression}`);
  // zlib verlangt eine Grenze von mindestens 1
  const out = new Uint8Array(inflateRawSync(gepackt, { maxOutputLength: Math.max(1, originalSize) }));
  if (out.length > originalSize) throw new Error("Der Eintrag ist größer als angegeben");
  return out;
}

/**
 * Entpackt die Einträge, die `filter` auswählt. `filter` läuft wie bei fflate für jeden Eintrag des Inhaltsverzeichnisses,
 * auch wenn dessen Daten fehlen, und darf mit einer Ausnahme abbrechen. Wirft, wenn die Datei kein ZIP oder beschädigt ist,
 * das Verzeichnis weniger Einträge hat, als das Ende der ZIP nennt, oder ein Eintrag größer ist, als das Verzeichnis sagt: Die dort genannten Größen zu zählen, begrenzt deshalb Speicher und
 * Rechenzeit, auch wenn mehrere Einträge auf denselben Datenblock zeigen.
 */
export function zipLesen(d: Uint8Array, filter: (file: UnzipFileInfo) => boolean): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const { anzahl, start } = verzeichnis(d);
  // let: Beginn des nächsten Eintrags im Verzeichnis; er folgt aus den Längen des vorigen
  let at = start;
  // let: Zähler; die Anzahl nennt die Datei, ein Array dieser Größe legt Haben deshalb nicht an
  for (let i = 0; i < anzahl; i++) {
    // Die Anzahl steht nur im Ende der Datei; ohne diese Prüfung läse die Schleife hinter den Einträgen Nullen weiter
    if (at + 46 > d.length || u32(d, at) !== 0x02014b50) throw new Error("Im Verzeichnis fehlen Einträge");
    const zusatz = at + 46 + u16(d, at + 28);
    const zusatzEnde = zusatz + u16(d, at + 30);
    // Bit 11: Name in UTF-8, sonst ein Zeichen je Byte
    const name = strFromU8(d.subarray(at + 46, zusatz), !(u16(d, at + 8) & 2048));
    const [originalSize, size, ort] = zip64Werte(d, zusatz, zusatzEnde, [u32(d, at + 24), u32(d, at + 20), u32(d, at + 42)]) as [number, number, number];
    const file = { name, size, originalSize, compression: u16(d, at + 10) };
    at = zusatzEnde + u16(d, at + 32);
    if (!filter(file)) continue;
    const daten = ort + 30 + u16(d, ort + 26) + u16(d, ort + 28);
    files[name] = entpacke(d.subarray(daten, daten + size), file);
  }
  return files;
}
