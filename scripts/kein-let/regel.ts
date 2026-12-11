/*
 * Kein `let` im Produktionscode (docs/entwicklung.md, Konventionen, „Funktional statt objektorientiert“): Ein `let`
 * zeigt meist eine fehlende Funktion, die den Wert zurückgibt. Tests und ihre Helfer sind ausgenommen (istTestcode). Gesucht wird im Syntaxbaum von oxc-parser, nicht im Text, damit `let` in Zeichenketten und Kommentaren
 * nicht zählt; jede Form zählt: `let x`, `for (let …)`, `let [a] =`, `let { a } =`. Der TypeScript-Compiler ab Version 7
 * parst nur noch in seinem Go-Prozess, oxc-parser läuft im selben Prozess und prüft schon scripts/einheiten/.
 * Ältere Stellen stehen in altstellen.json, je Datei die Deklaration (`let` und die Namen) mit ihrer Anzahl; ein
 * Biome-Plugin (GritQL) kennt keine solche Liste.
 */

import { parseSync } from "oxc-parser";
import { type Allowed, excessFindings, type Finding, removableEntries } from "../altstellen/altstellen.ts";

export type Report = { file: string; message: string };

const TEST_VERZEICHNIS = /(^|\/)(e2e|test-fixtures)\//;
/** Tests, Testhelfer und -daten (`test-db.ts`, `testbank.ts`, `own-invoice-fixtures.ts`, `lstb.testdaten.ts`), Konfiguration von Vitest und Playwright */
const TEST_DATEI = /(^|\/)(test|vitest|playwright)[^/]*$|\.(test|spec|testdaten)\.[^/]+$|-(fixtures|testhilfe)\.[^/]+$/;

/** Testcode, den die Prüfung auslässt; `pfad` relativ zum Repository mit `/` */
export const istTestcode = (pfad: string) => TEST_VERZEICHNIS.test(pfad) || TEST_DATEI.test(pfad);

type Knoten = { start: number; end: number; typeAnnotation?: { start: number } | null };
type Deklaration = { kind: string; start: number; declarations: { id: Knoten }[] };

/** Die Namen ohne Typangabe, Leerraum zusammengefasst: `let x: number = 1, [a, b] = l` → `x, [a, b]` */
const namen = (code: string, deklaration: Deklaration) =>
  deklaration.declarations
    .map(({ id }) =>
      code
        .slice(id.start, id.typeAnnotation?.start ?? id.end)
        .replace(/\s+/g, " ")
        .trim(),
    )
    .join(", ");

const istLet = (wert: object): wert is Deklaration => (wert as { type?: unknown }).type === "VariableDeclaration" && (wert as Deklaration).kind === "let";

/** Alle `let`-Deklarationen unter einem Knoten des Syntaxbaums, auch verschachtelte */
const letKnoten = (wert: unknown): Deklaration[] => {
  if (Array.isArray(wert)) return wert.flatMap(letKnoten);
  if (wert === null || typeof wert !== "object") return [];
  return [...(istLet(wert) ? [wert] : []), ...Object.values(wert).flatMap(letKnoten)];
};

/** Der Syntaxbaum; bei einem Parse-Fehler wäre er leer oder unvollständig, und die Datei ginge ungeprüft durch */
function programm(datei: string, code: string) {
  const { program, errors } = parseSync(datei, code);
  if (errors.length > 0) throw new Error(`${datei}: nicht lesbar (${errors[0]?.message}), kein-let prüft sie nicht`);
  return program;
}

/** Jede `let`-Deklaration mit Zeile, nach ihrer Stelle im Code; `datei` bestimmt nur die Sprache (TS, TSX, JS) */
export function letDeklarationen(datei: string, code: string): Finding[] {
  return letKnoten(programm(datei, code))
    .sort((a, b) => a.start - b.start)
    .map((deklaration) => ({
      line: code.slice(0, deklaration.start).split("\n").length,
      declaration: `let ${namen(code, deklaration)}`,
    }));
}

const WEG = "zuerst eine Funktion extrahieren, die den Wert zurückgibt, sonst `const` mit Ausdrücken, map/filter/reduce oder Array.from";

/** Fehler: `let`, die in ihrer Datei öfter vorkommen, als altstellen.json erlaubt */
export function neueLet(found: Record<string, Finding[]>, allowed: Allowed): Report[] {
  return excessFindings(found, allowed).map(({ file, line, declaration, count, allowed: limit }) => ({
    file: `${file}:${line}`,
    message: `\`${declaration}\`: kein \`let\` (${count}× in der Datei, erlaubt ${limit}). Stattdessen ${WEG}.`,
  }));
}

/** Hinweis: Einträge in altstellen.json, die seltener oder nicht mehr vorkommen */
export function entbehrlicheAltstellen(found: Record<string, Finding[]>, allowed: Allowed): Report[] {
  return removableEntries(found, allowed).map(({ file, declaration, count, allowed: limit }) => ({
    file,
    message: `\`${declaration}\` noch ${count}× statt ${limit}×: kann mit \`bun scripts/kein-let/pruefen.ts --aufraeumen\` aus altstellen.json.`,
  }));
}
