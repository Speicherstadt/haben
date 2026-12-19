/*
 * Liest die Laufzeiten der Vitest-Dateien aus den Job-Logs grüner CI-Läufe auf main und schreibt sie nach
 * scripts/ci/vitest-laufzeiten.json, nach der test-teil.ts die Dateien auf die Teile verteilt.
 *
 *   bun scripts/ci/laufzeiten.ts               die letzten drei grünen Läufe von ci.yml auf main
 *   bun scripts/ci/laufzeiten.ts <run-id> …    bestimmte Läufe
 *
 * Über mehrere Läufe zählt je Datei der höchste Wert, damit ein Teil auch auf einem langsamen Runner im Budget bleibt.
 *
 * Braucht `gh` mit Lesezugriff auf das Repository. Die Logs reichen: Vitest schreibt je Datei die Dauer.
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";

export interface VitestLaufzeiten {
  quelle: string;
  /** Millisekunden je Datei, Pfad vom Wurzelordner des Repositorys */
  dateien: Record<string, number>;
}

const VITEST_ZEILE = /^\S+Z\s+[✓×↓]\s+(\S+\.test\.tsx?)\s+\(\d+ tests?[^)]*\)(?:\s+(\d+)ms)?/;

/** Millisekunden je Vitest-Datei aus dem Log eines Vitest-Jobs */
export function vitestAusLog(log: string): Map<string, number> {
  const dateien = new Map<string, number>();
  for (const roh of log.split("\n")) {
    const treffer = VITEST_ZEILE.exec(stripVTControlCharacters(roh).trim());
    if (!treffer) continue;
    const [, datei, ms] = treffer;
    // Eine Datei kann in einem Job zweimal laufen (Teil 1 prüft PDF-Funktionen auch ohne Poppler): die längere zählt
    dateien.set(datei!, Math.max(dateien.get(datei!) ?? 0, Number(ms ?? 0)));
  }
  return dateien;
}

/** Führt die Werte mehrerer Jobs und Läufe zusammen: der höchste Wert zählt */
export function zusammen<T>(karten: readonly Map<string, T>[], groesser: (a: T, b: T) => boolean): Record<string, T> {
  const ergebnis = new Map<string, T>();
  for (const karte of karten)
    for (const [name, wert] of karte) {
      const bisher = ergebnis.get(name);
      if (bisher === undefined || groesser(wert, bisher)) ergebnis.set(name, wert);
    }
  return Object.fromEntries([...ergebnis].sort(([a], [b]) => a.localeCompare(b)));
}

/** JSON mit einem Eintrag je Zeile, damit ein neuer Stand im Diff lesbar bleibt (so lässt Biome es stehen) */
export function alsJson(daten: object): string {
  const zeilen = Object.entries(daten).map(([schluessel, wert]) => {
    if (typeof wert !== "object" || wert === null) return `  ${JSON.stringify(schluessel)}: ${JSON.stringify(wert)}`;
    const eintraege = Object.entries(wert).map(([name, ms]) => `    ${JSON.stringify(name)}: ${JSON.stringify(ms)}`);
    return `  ${JSON.stringify(schluessel)}: {\n${eintraege.join(",\n")}\n  }`;
  });
  return `{\n${zeilen.join(",\n")}\n}\n`;
}

const REPO = "Speicherstadt/haben";
const gh = (pfad: string) => execFileSync("gh", ["api", pfad], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

if (import.meta.main) {
  const laeufe = process.argv.slice(2);
  if (laeufe.length === 0)
    for (const { id } of JSON.parse(gh(`repos/${REPO}/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page=3`)).workflow_runs)
      laeufe.push(String(id));
  if (laeufe.length === 0) throw new Error("Kein grüner Lauf von ci.yml auf main gefunden");
  const jobs = laeufe.flatMap(
    (lauf) => (JSON.parse(gh(`repos/${REPO}/actions/runs/${lauf}/jobs?per_page=100`)) as { jobs: { id: number; name: string; conclusion: string }[] }).jobs,
  );
  // Ein übersprungener Job (Lauf nur mit Doku) hat kein Log
  const logs = (praefix: string) =>
    jobs.filter((job) => job.name.startsWith(praefix) && job.conclusion === "success").map((job) => gh(`repos/${REPO}/actions/jobs/${job.id}/logs`));
  const vitest = logs("test-teil").map(vitestAusLog);
  if (vitest.length === 0) throw new Error(`Läufe ${laeufe.join(", ")}: keine Jobs test-teil`);
  const quelle = `CI-Läufe ${laeufe.join(", ")} (https://github.com/${REPO}/actions)`;
  const daten: VitestLaufzeiten = { quelle, dateien: zusammen(vitest, (a, b) => a > b) };
  writeFileSync(new URL("./vitest-laufzeiten.json", import.meta.url), alsJson(daten));
  console.log(`${quelle}: ${Object.keys(daten.dateien).length} Vitest-Dateien`);
}
