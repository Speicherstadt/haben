/*
 * Kein natives Aufklappen in der Oberfläche (DESIGN.md, Aufklappen): Ein `<details>` mit dem Dreieck des Browsers und gezeichnete
 * Dreiecke (▶ ▸ ▾ ▼ ►) haben keinen Platz mehr. Was sich aufklappt, ist ein `EinklappAbschnitt` oder ein `Accordion` mit dem Pfeil ›;
 * nur `EinklappAbschnitt` selbst baut dafür auf `<details>`. Ältere Stellen, die ein Pull Request noch nicht ersetzt hat, stehen in
 * altstellen.json und werden wie beim Raster nur weniger.
 */

import type { Finding } from "../altstellen/altstellen.ts";

/** Die eine Datei, die `<details>` nutzen darf: der Baustein für alles Aufklappbare */
export const ERLAUBT = "apps/web/src/components/firma/EinklappAbschnitt.tsx";

const DETAILS = /<details\b/g;
const DREIECK = /[▶▸▾▼►▴▲◂◀]/g;

/** Kommentare durch Leerzeichen ersetzen, Zeilenumbrüche bleiben für die Zeilennummer; `//` in einer Zeichenkette bleibt */
const ohneKommentare = (code: string) =>
  code.replace(
    /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (kommentar, zeichenkette?: string) => zeichenkette ?? kommentar.replace(/[^\n]/g, " "),
  );

const zeile = (code: string, index: number) => code.slice(0, index).split("\n").length;

/** `<details>` und gezeichnete Dreiecke im Quelltext einer TSX-Datei, mit Zeile; Kommentare zählen nicht */
export function nativesAufklappen(tsx: string): Finding[] {
  const code = ohneKommentare(tsx);
  return [
    ...[...code.matchAll(DETAILS)].map((match) => ({ line: zeile(code, match.index), declaration: "<details>" })),
    ...[...code.matchAll(DREIECK)].map((match) => ({ line: zeile(code, match.index), declaration: `Dreieck ${match[0]}` })),
  ].sort((a, b) => a.line - b.line);
}
