import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ohneUnsichtbares } from "@haben/core";
import { characterInPdf } from "./satz.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Text, den Typst in PDF/A setzen kann (#3363): Für ein Zeichen ohne Glyphe bricht PDF/A ab. Wo der Text schon
 * unveränderlich gebucht ist (Kassenbuch), ließe er sich nicht mehr korrigieren; dort steht ein Ersatzzeichen. Auf dem
 * Rechner springen dafür Systemschriften ein, im Container nicht. Was geht, steht deshalb in der Schrift selbst.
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

const graphemes = (value: string) => [...segmenter.segment(value.normalize("NFC"))].map(({ segment }) => segment);
const segments = (value: string) => graphemes(value.replace(/\p{Cc}+/gu, " "));

/** Ob Typst jedes Zeichen setzen kann, für Text, den ein festgeschriebener Beleg später unverändert an einen neuen weitergibt */
export const isPrintable = (value: string): boolean => segments(value).every(hasGlyphs);

/** Ergebnis der Probe je Zeichen: Sie wartet auf den Render-Prozess, der auch die PDFs setzt */
const probed = new Map<string, boolean>();

async function printsElsewhere(character: string): Promise<boolean> {
  const known = probed.get(character);
  if (known !== undefined) return known;
  const prints = await characterInPdf(character);
  probed.set(character, prints);
  return prints;
}

/**
 * Das erste Zeichen, an dem ein PDF scheitert, sonst null; ein zusammengesetztes Emoji zählt als eines. Genauer als
 * isPrintable: Typst setzt auch ★ oder Hebräisch, aus anderen Schriften. Welche, weiß nur Typst selbst (#4418). Akzente und
 * Vokalzeichen (\p{M}) zählen nicht, denn ob sie gehen, hängt vom Buchstaben davor ab.
 */
export async function unprintableCharacter(value: string): Promise<string | null> {
  const fails = async (character: string) => !/\p{M}/u.test(character) && !hasGlyphs(character) && !(await printsElsewhere(character));
  // Nacheinander, damit nach dem ersten Treffer keine Probe mehr läuft
  for (const segment of graphemes(value)) for (const character of segment) if (await fails(character)) return segment;
  return null;
}

const replaceMissing = (segment: string) => (hasGlyphs(segment) ? segment : REPLACEMENT);

/** Ersetzt Zeichen ohne Glyphe in mehrzeiligem Text; unsichtbare fallen weg, statt als Ersatzzeichen aufzutauchen */
export const withReplacements = (value: string): string =>
  value
    .split("\n")
    .map((line) =>
      segments(line)
        .map((segment) => (hasGlyphs(segment) ? segment : replaceMissing(ohneUnsichtbares(segment))))
        .join(""),
    )
    .join("\n");

/** Ersetzt Zeichen ohne Glyphe, etwa Emojis, und lässt sehr lange Wörter umbrechen */
export function printableText(value: string): string {
  const clean = segments(value).map(replaceMissing).join("");
  return clean.replace(/\S{19,}/gu, (word) => word.match(new RegExp(`.{1,${WORD_LENGTH}}`, "gu"))!.join(ZERO_WIDTH_SPACE));
}
