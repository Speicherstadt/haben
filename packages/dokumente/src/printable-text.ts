import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_DIR, textInPdf } from "./typst-compiler.ts";

/*
 * Text, den Typst in PDF/A setzen kann (#3363): Für ein Zeichen ohne Glyphe bricht PDF/A ab. Wo der Text schon
 * unveränderlich gebucht ist (Kassenbuch), ließe er sich nicht mehr korrigieren; dort steht ein Ersatzzeichen. Auf dem
 * Rechner springen dafür Systemschriften ein, im Container nicht. Was geht, sagen deshalb die mitgelieferten Schriften: für
 * fast jeden Text die Zeichentabelle der Hausschrift, für den Rest eine Probe mit Typst (#4418).
 */

const FONT = join(PACKAGE_DIR, "fonts", "IBMPlexSans-Regular.ttf");
const REPLACEMENT = "□";
/** Ab dieser Länge ohne Leerzeichen darf ein Wort umbrechen, sonst schiebt es die Spalten übereinander */
const WORD_LENGTH = 18;
const ZERO_WIDTH_SPACE = "​";

const segmenter = new Intl.Segmenter("de", { granularity: "grapheme" });

const range = (start: number, end: number) => Array.from({ length: end - start + 1 }, (_, i) => start + i);

/** Codepunkte mit Glyphe aus der Tabelle „cmap“, Format 4 (OpenType-Spezifikation, cmap: Segment mapping to delta values) */
function readCodePoints(font: Buffer): ReadonlySet<number> {
  const tables = range(0, font.readUInt16BE(4) - 1).map((i) => 12 + i * 16);
  const record = tables.find((at) => font.toString("latin1", at, at + 4) === "cmap");
  if (record === undefined) throw new Error("Die Schrift hat keine Tabelle „cmap“.");
  const cmap = font.readUInt32BE(record + 8);
  const subtables = range(0, font.readUInt16BE(cmap + 2) - 1).map((i) => cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4));
  const sub = subtables.find((at) => font.readUInt16BE(at) === 4);
  if (sub === undefined) throw new Error("Die Schrift hat keine Zeichentabelle im Format 4.");
  const size = font.readUInt16BE(sub + 6);
  const glyph = (segment: number, code: number) => {
    const start = font.readUInt16BE(sub + 16 + size + segment);
    const delta = font.readUInt16BE(sub + 16 + 2 * size + segment);
    const offsetAt = sub + 16 + 3 * size + segment;
    const offset = font.readUInt16BE(offsetAt);
    if (offset === 0) return (code + delta) % 0x10000;
    return font.readUInt16BE(offsetAt + offset + 2 * (code - start));
  };
  const codes = range(0, size / 2 - 1).flatMap((i) => {
    const end = font.readUInt16BE(sub + 14 + 2 * i);
    const start = font.readUInt16BE(sub + 16 + size + 2 * i);
    return start === 0xffff ? [] : range(start, end).filter((code) => glyph(2 * i, code) !== 0);
  });
  return new Set(codes);
}

const cache: { codePoints?: ReadonlySet<number> } = {};

const hasGlyphs = (segment: string) => {
  cache.codePoints ??= readCodePoints(readFileSync(FONT));
  const { codePoints } = cache;
  return [...segment].every((c) => codePoints.has(c.codePointAt(0)!));
};

const segments = (value: string) => [...segmenter.segment(value.normalize("NFC"))].map(({ segment }) => segment);

/** Ergebnisse der Probe: Sie kostet je Zeichen gut eine Millisekunde, ein langer hebräischer Text sonst viele Sekunden */
const probed = new Map<string, boolean>();
const PROBED_MAX = 10_000;

function probe(segment: string): boolean {
  const known = probed.get(segment);
  if (known !== undefined) return known;
  const result = textInPdf(segment);
  if (probed.size >= PROBED_MAX) probed.clear();
  probed.set(segment, result);
  return result;
}

const settable = (segment: string) => (!/\p{Cc}/u.test(segment) && hasGlyphs(segment)) || probe(segment);

/** Das erste Zeichen, an dem das PDF scheiterte, sonst null; ein zusammengesetztes Emoji zählt als eines */
export const unprintableCharacter = (value: string): string | null => segments(value).find((segment) => !settable(segment)) ?? null;

/** Ob Typst jedes Zeichen setzen kann, für Text, den ein festgeschriebener Beleg später unverändert an einen neuen weitergibt */
export const isPrintable = (value: string): boolean => unprintableCharacter(value) === null;

/** Ersetzt nur, was Typst nicht setzen kann, für mehrzeiligen Text auf Belegen; druckbarer Text bleibt, wie er ist */
export const withReplacements = (value: string): string =>
  isPrintable(value)
    ? value
    : segments(value)
        .map((segment) => (settable(segment) ? segment : REPLACEMENT))
        .join("");

/** Einzeiliger Text: ersetzt Zeichen ohne Glyphe, etwa Emojis, und lässt sehr lange Wörter umbrechen */
export function printableText(value: string): string {
  const clean = withReplacements(value.replace(/\p{Cc}+/gu, " ")).normalize("NFC");
  return clean.replace(/\S{19,}/gu, (word) => word.match(new RegExp(`.{1,${WORD_LENGTH}}`, "gu"))!.join(ZERO_WIDTH_SPACE));
}
