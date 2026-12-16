/*
 * Liest aus einer OTF- oder TTF-Datei, was Haben beim Hochladen eigener Schriften (#1376) braucht: Familie und Schnitt
 * aus der Tabelle „name“ und das Einbettungsrecht aus „OS/2“ (fsType). Aufbau nach OpenType 1.9.1, Kapitel „Font file“,
 * „name“ und „OS/2“ (https://learn.microsoft.com/typography/opentype/spec/). Die Familie bestimmt Haben wie Typst 0.14.2,
 * denn unter diesem Namen muss eine Vorlage sie nennen: typst-library/src/text/font/book.rs (FontInfo::from_ttf,
 * find_name, typographic_family) und ttf-parser 0.25.1, src/tables/name.rs (is_unicode_encoding).
 */

export interface SchriftInfo {
  /** Familie, unter der Typst die Schrift findet und eine Vorlage sie nennt, etwa „Hausschrift Pro“ */
  family: string;
  /** Schnitt, etwa „Bold Italic“ */
  style: string;
  /** fsType schränkt das Einbetten ein: nur als Bitmap (Bitmap only) oder nur ganz (No subsetting). Typst setzt sie trotzdem */
  embeddingRestricted: boolean;
}

export class SchriftFehler extends Error {}

const SFNT = new Set([0x00010000, 0x74727565 /* true */, 0x4f54544f /* OTTO */]);
const WOFF = new Set([0x774f4646 /* wOFF */, 0x774f4632 /* wOF2 */]);
const TTC = 0x74746366; /* ttcf */

/** Name-IDs: Familie (1) wie Typst; zur Anzeige der Schnitt typografisch (17), sonst der alte (2) */
const FAMILY = 1;
const STYLE = [17, 2];
/** fsType: Restricted License embedding (Bits 0 bis 3 = 2) lehnt Typst im PDF/A ab; No subsetting (Bit 8) und Bitmap embedding only (Bit 9) nicht */
const RESTRICTED = 0x0002;
const NO_SUBSETTING_OR_BITMAP_ONLY = 0x0300;

export function schriftInfo(bytes: Uint8Array): SchriftInfo {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 12) throw new SchriftFehler("Die Datei ist keine Schrift.");
  const magic = view.getUint32(0);
  if (WOFF.has(magic)) throw new SchriftFehler("WOFF ist ein Format für Webseiten. Lade die Schrift als OTF oder TTF hoch.");
  if (magic === TTC) throw new SchriftFehler("Schriftsammlungen (.ttc) gehen nicht. Lade jeden Schnitt als eigene OTF- oder TTF-Datei hoch.");
  if (!SFNT.has(magic)) throw new SchriftFehler("Die Datei ist keine OTF- oder TTF-Schrift.");
  const tables = tabellen(view);
  const name = tables.get("name");
  if (!name) throw new SchriftFehler("Die Schrift hat keine Namen (Tabelle „name“ fehlt).");
  if (name.length < 6) throw new SchriftFehler("Die Namen der Schrift sind beschädigt (Tabelle „name“ zu kurz).");
  const names = namen(view, name);
  const family = typographicFamily(names.get(FAMILY) ?? "");
  if (!family) throw new SchriftFehler("Die Schrift nennt keinen Familiennamen.");
  const style = STYLE.map((id) => names.get(id)?.trim()).find(Boolean) ?? "Regular";
  const os2 = tables.get("OS/2");
  const fsType = os2 && os2.length >= 10 ? view.getUint16(os2.offset + 8) : 0;
  if ((fsType & 0x000f) === RESTRICTED)
    throw new SchriftFehler(
      "Die Datei verbietet jedes Einbetten. In ein PDF/A darf sie nicht, Typst setzt mit ihr kein PDF. Frag beim Hersteller nach einer Fassung für Dokumente.",
    );
  return { family, style, embeddingRestricted: (fsType & NO_SUBSETTING_OR_BITMAP_ONLY) !== 0 };
}

const SEPARATORS = [" ", "-", "_"];
const MODIFIERS = ["extra", "ext", "ex", "x", "semi", "sem", "sm", "demi", "dem", "ultra"];
// biome-ignore format: wie in Typst eine Zeile je Gruppe
const SUFFIXES = [
  "normal", "italic", "oblique", "slanted",
  "thin", "th", "hairline", "light", "lt", "regular", "medium", "med",
  "md", "bold", "bd", "demi", "extb", "black", "blk", "bk", "heavy",
  "narrow", "condensed", "cond", "cn", "cd", "compressed", "expanded", "exp",
];

/**
 * Familie aus Name-ID 1 ohne angehängte Stilwörter, Zeile für Zeile wie typographic_family in Typst 0.14.2, aber
 * ohne Typsts Ausnahmen je PostScript-Name (font/exceptions.rs: Noto, Latin Modern, New Computer Modern und einige
 * mehr); stimmt der Name dort nicht, meldet ihn der Hinweis auf fehlende Schriften
 */
export function typographicFamily(name: string): string {
  const family = name.trim().replace(/^\.+/, "");
  const lower = family.replace(/[A-Z]/g, (c) => c.toLowerCase());
  let len = Number.POSITIVE_INFINITY;
  let trimmed = lower;
  while (trimmed.length < len) {
    len = trimmed.length;
    let t = trimmed;
    let shortened = false;
    for (let s = SUFFIXES.find((x) => t.endsWith(x)); s; s = SUFFIXES.find((x) => t.endsWith(x))) {
      t = t.slice(0, -s.length);
      shortened = true;
    }
    if (!shortened) break;
    if (SEPARATORS.includes(t.at(-1) ?? "")) {
      t = t.slice(0, -1);
      trimmed = t;
    }
    const modifier = MODIFIERS.find((x) => t.endsWith(x));
    const davor = modifier ? t.slice(0, -modifier.length) : "";
    if (modifier && SEPARATORS.includes(davor.at(-1) ?? "")) trimmed = davor.slice(0, -1);
  }
  return family.slice(0, len);
}

/** Tabellenverzeichnis: Tag, Beginn und Länge je Tabelle; was über das Dateiende reicht, fehlt */
function tabellen(view: DataView): Map<string, { offset: number; length: number }> {
  const count = view.getUint16(4);
  const result = new Map<string, { offset: number; length: number }>();
  for (let i = 0; i < count; i++) {
    const record = 12 + i * 16;
    if (record + 16 > view.byteLength) break;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((k) => view.getUint8(record + k)));
    const offset = view.getUint32(record + 8);
    const length = view.getUint32(record + 12);
    if (offset + length <= view.byteLength) result.set(tag, { offset, length });
  }
  return result;
}

/**
 * Namen nach ID wie find_name in Typst: je ID der erste Eintrag in der Reihenfolge der Tabelle, der Unicode ist (Plattform 0,
 * oder Windows mit Kodierung 0 oder 1) oder Macintosh Roman (Plattform 1, Kodierung 0); die Sprache zählt nicht
 */
function namen(view: DataView, table: { offset: number; length: number }): Map<number, string> {
  const count = view.getUint16(table.offset + 2);
  const strings = table.offset + view.getUint16(table.offset + 4);
  const found = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const record = table.offset + 6 + i * 12;
    if (record + 12 > table.offset + table.length) break;
    const [platform, encoding, , id, length, offset] = [0, 2, 4, 6, 8, 10].map((k) => view.getUint16(record + k)) as number[] as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const start = strings + offset;
    if (found.has(id) || start + length > view.byteLength) continue;
    const raw = new Uint8Array(view.buffer, view.byteOffset + start, length);
    const unicode = platform === 0 || (platform === 3 && (encoding === 0 || encoding === 1));
    const macRoman = platform === 1 && encoding === 0;
    if (unicode) {
      // Wie String::from_utf16 in ttf-parser: ungültiges UTF-16 zählt nicht, der nächste Eintrag gilt
      const text = utf16(raw);
      if (text !== null) found.set(id, text);
    } else if (macRoman) found.set(id, new TextDecoder("macintosh").decode(raw));
  }
  return found;
}

function utf16(raw: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-16be", { fatal: true }).decode(raw);
  } catch {
    return null;
  }
}
