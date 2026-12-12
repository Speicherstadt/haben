// Auswahl für die Knöpfe F/K/U (toggleTextStyle): auf ganze Wörter, Platzhalter und Stücke erweitern oder am Rand kürzen
import { RECURRING_PLACEHOLDERS } from "./recurring.ts";
import { maskedSpanEdge } from "./text-format-spans.ts";
import { parseTextFormatting } from "./text-format.ts";

const EDGE = /[\s*_]/;
export const MARKER = /[*_]/;
const ALNUM = /[\p{L}\p{N}]/u;
const DIGIT = /\p{N}/u;
// Wie im Parser: Neben diesen Zeichen öffnet oder schließt keine Auszeichnung. Dazu kombinierende Zeichen,
// sonst endet ein Wort mit getrennt gespeichertem Umlaut (u + U+0308, so liefert macOS Dateinamen) mittendrin.
const WORD = /[\p{L}\p{M}\p{N}/\\]/u;
const OPENING = /^[([{„“‚‘"'«‹]+/u;
const CLOSING = /[.,;:!?)}\]“”"'’‘»›]+$/u;
const PLACEHOLDERS = Object.keys(RECURRING_PLACEHOLDERS).map((name) => `{${name}}`);

/** Die Stellen von `from` bis vor `to`, aufsteigend */
const positions = (from: number, to: number): number[] => Array.from({ length: Math.max(to - from, 0) }, (_, index) => from + index);

/** Ende des Laufs ab `from`: die erste Stelle vor `limit`, an der `belongs` nicht gilt, sonst `limit`; `from`, wenn es schon dahinter liegt */
export function runEnd(from: number, limit: number, belongs: (at: number) => boolean): number {
  return positions(from, limit).find((at) => !belongs(at)) ?? Math.max(from, limit);
}

/** Anfang des Laufs, der vor `to` endet: rückwärts bis `limit`, solange `belongs` für die Stelle davor gilt; `to`, wenn es schon davor liegt */
export function runStart(to: number, limit: number, belongs: (at: number) => boolean): number {
  const outside = positions(limit, to).findLast((at) => !belongs(at));
  return outside === undefined ? Math.min(to, limit) : outside + 1;
}

function trimRange(text: string, from: number, to: number, edge: RegExp): [number, number] {
  const isEdge = (at: number) => edge.test(text[at]!);
  const start = runEnd(from, to, isEdge);
  return [start, runStart(to, start, isEdge)];
}

/** Leerraum am Rand gehört nicht zur Auszeichnung; einzelne Zeichen auch nicht, ein vollständiges Paar schon. */
export function narrow(text: string, from: number, to: number): [number, number] {
  const [start, end] = trimRange(text, from, to, /\s/);
  // Mitten in `__` beginnt nur scheinbar ein Paar: `_x_` aus `__x__` ist nicht kursiv
  const cutsMarker = (MARKER.test(text[start] ?? "") && text[start - 1] === text[start]) || (MARKER.test(text[end - 1] ?? "") && text[end] === text[end - 1]);
  const complete = !cutsMarker && parseTextFormatting(text.slice(start, end)).some((run) => run.bold || run.italic || run.underline);
  return complete ? [start, end] : trimRange(text, start, end, EDGE);
}

function joinsWord(text: string, at: number): boolean {
  const char = text[at] ?? "";
  const [before, after] = [text[at - 1] ?? "", text[at + 1] ?? ""];
  // Neben einem Platzhalter auch: Aus `{quartal}.{jahr}` wird `Q4.2026`, und mitten darin läse der Parser keine Zeichen mehr
  const dotJoins =
    (ALNUM.test(before) || PLACEHOLDERS.some((p) => text.endsWith(p, at))) && (ALNUM.test(after) || PLACEHOLDERS.some((p) => text.startsWith(p, at + 1)));
  // Der Punkt in „datei.zip“ und das Komma in „1.000,50“ halten das Wort zusammen, am Satzende nicht
  // Die Backticks eines Bereichs (#2102) gehören zu seinem Wort, sonst kämen Zeichen zwischen Backtick und Inhalt
  return WORD.test(char) || maskedSpanEdge(text, at) || (char === "." && dotJoins) || (char === "," && DIGIT.test(before) && DIGIT.test(after));
}

/** Auszeichnungen wirken nur an Wortgrenzen, also wird die Auswahl auf ganze Wörter erweitert. */
function toWord(text: string, from: number, to: number): [number, number] {
  const joins = (at: number) => joinsWord(text, at);
  return [runStart(from, 0, joins), runEnd(to, text.length, joins)];
}

/** Ein Platzhalter bleibt ganz, gleich welches Feld ihn kennt: Mit Zeichen in den Klammern ließe er sich nicht mehr ersetzen. */
export function toPlaceholder(text: string, from: number, to: number): [number, number] {
  // Die Klammerpaare überschneiden sich nicht, also steht jede Stelle in höchstens einem
  const pairs = [...text.matchAll(/\{[^{}\s]*\}/g)].map((match) => [match.index, match.index + match[0].length] as const);
  const around = (at: number) => pairs.find(([open, close]) => open < at && at < close);
  return [around(from)?.[0] ?? from, around(to)?.[1] ?? to];
}

/**
 * Ganze Wörter samt direkt anschließender Platzhalter: `*Wartung*{jahr}` liest der Parser als fett, nach dem
 * Ersetzen steht dort aber `*Wartung*2026`, und vor einer Ziffer schließt das Zeichen nicht mehr.
 */
export function toWordWithPlaceholders(text: string, from: number, to: number): [number, number] {
  return withAdjacentPlaceholders(text, ...toPlaceholder(text, ...toWord(text, from, to)));
}

/** Erweitert, bis sich nichts mehr ändert; so tief, wie Platzhalter und Wörter direkt aneinanderhängen */
function withAdjacentPlaceholders(text: string, start: number, end: number): [number, number] {
  const left = PLACEHOLDERS.find((placeholder) => text.endsWith(placeholder, start))?.length ?? 0;
  const right = PLACEHOLDERS.find((placeholder) => text.startsWith(placeholder, end))?.length ?? 0;
  const [nextStart, nextEnd] = toPlaceholder(text, ...toWord(text, start - left, end + right));
  return nextStart === start && nextEnd === end ? [start, end] : withAdjacentPlaceholders(text, nextStart, nextEnd);
}

/** Direkt an `*Wort*` gehört der Cursor zum Wort: Ein leeres Paar daneben läse der Parser als lose Zeichen. */
export function wordBesideMarkers(text: string, at: number): [number, number] | null {
  const before = at - /[*_]*$/.exec(text.slice(0, at))![0].length;
  const after = at + /^[*_]*/.exec(text.slice(at))![0].length;
  for (const probe of [before, after]) {
    if (probe === at) continue;
    const range = toWordWithPlaceholders(text, probe, probe);
    if (range[0] < range[1]) return range;
  }
  return null;
}

/** Das ganze durch Leerraum begrenzte Stück ohne Satzzeichen am Rand: In Pfaden bleiben Zeichen sonst wörtlich. */
export function toToken(text: string, from: number, to: number): [number, number] {
  const inToken = (at: number) => !/\s/.test(text[at]!);
  const [start, end] = [runStart(from, 0, inToken), runEnd(to, text.length, inToken)];
  const token = text.slice(start, end);
  return [start + (OPENING.exec(token)?.[0].length ?? 0), end - (CLOSING.exec(token)?.[0].length ?? 0)];
}
