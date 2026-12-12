/**
 * Auszug der von ELSTER unterstützten Finanzämter: Bundesfinanzamtsnummer und Name, auch die Testfinanzämter.
 * Einträge der Deltadokumentation mit „(alt)“ (GEAENDERT_ALTE_VERSION) und gelöschte (GELOESCHT) fallen weg.
 *
 * Quelle: ELSTER, Schnittstellenbeschreibungen, Dokumentationen, „Finanzamtsdaten.xlsx“
 * (https://download.elster.de/download/schnittstellen/Finanzamtsdaten.xlsx), erzeugt aus GemFA 2.0 des BZSt.
 * Aufruf mit der entpackten Datei (eine xlsx ist ein Zip):
 *   unzip -o Finanzamtsdaten.xlsx -d <Ordner>
 *   bun scripts/finanzaemter/auszug.ts <Ordner> packages/core/src/finanzaemter.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [dir, out] = process.argv.slice(2);
if (!dir || !out) throw new Error("Aufruf: bun scripts/finanzaemter/auszug.ts <entpackte Finanzamtsdaten.xlsx> <Ausgabe.json>");
const read = (path: string) => readFileSync(join(dir, path), "utf8");
const entities = (text: string) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name]!);

const strings = [...read("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
  entities([...m[1]!.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1]).join("")),
);
const rows = (xml: string): string[][] =>
  [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
    [...row[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((cell) => {
      const value = /<v>([^<]*)<\/v>/.exec(cell[2] ?? "")?.[1] ?? "";
      return /\bt="s"/.test(cell[1]!) ? strings[Number(value)]! : entities(value);
    }),
  );

const sheets = [...read("xl/_rels/workbook.xml.rels").matchAll(/Target="\/?(?:xl\/)?(worksheets\/[^"]+)"/g)].map((m) => `xl/${m[1]}`);
const zeilen = sheets.flatMap((sheet) => rows(read(sheet)));
const datenstand = zeilen.map(([zelle]) => /^Dokumentation erzeugt mit Daten vom (\d{2}\.\d{2}\.\d{4})/.exec(zelle ?? "")?.[1]).find(Boolean) ?? "";
const eintraege = zeilen
  .filter(([nummer, name, aenderung]) => /^\d{4}$/.test(nummer ?? "") && name && aenderung !== "GELOESCHT")
  .map(([nummer, name]) => [nummer!, name!.replace(/\s+/g, " ").trim()] as const);
const doppelt = eintraege.map(([nummer]) => nummer).find((nummer, i, alle) => alle.indexOf(nummer) !== i);
if (doppelt) throw new Error(`Finanzamt ${doppelt} steht doppelt in der Liste`);
if (!datenstand) throw new Error("Datenstand der Liste nicht gefunden (Blatt „Allg. Information“)");
const sortiert = Object.fromEntries([...eintraege].sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(out, `${JSON.stringify({ stand: datenstand, finanzaemter: sortiert }, null, 2)}\n`);
console.log(`${Object.keys(sortiert).length} Finanzämter, Stand ${datenstand}`);
