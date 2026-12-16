/**
 * Die Liste PLZ → Ort für Deutschland (#2393) neu erzeugen, mit Netz, mit jedem Release: `bun scripts/plz-orte/erzeugen.ts`
 *
 * Quelle ist der Postal-Codes-Export von GeoNames (CC BY 4.0, https://download.geonames.org/export/zip/, Datei DE.zip),
 * dieselben Spalten wie in dessen README. Hat eine PLZ Zeilen mit Genauigkeit in Spalte 12, zählen nur sie. Sonst zählen
 * ihre Namen, die nach einem Ort aussehen, und nicht nach einer Firma oder Behörde mit eigener PLZ wie „BMW“:
 * - der Name oder sein Grundname vor „/“, „(“ oder „,“ steht anderswo mit Genauigkeit („Frankenberg/Sachsen“ wegen
 *   „Frankenberg (Eder)“, „Potsdam“), oder
 * - die Zeile liegt auf ganzen Bogenminuten (Eschbronn 48,25/8,4667): So führt GeoNames Orte aus älteren Ortslisten,
 *   Firmen und Behörden haben die genaue Lage ihrer Anschrift.
 * Echte Orte, auf die keins davon zutrifft, fehlen; ein getippter Ort bleibt trotzdem stehen.
 * Doppelte Namen fallen unter den Tisch, „Rehfelde Rehfelde“ wird zu „Rehfelde“, „Thalheim / Erzgebirge“ zu
 * „Thalheim/Erzgebirge“, Orte je PLZ stehen alphabetisch.
 * Geschrieben wird apps/web/src/lib/plz-orte-de.json im Format von Biome; das Skript formatiert die Datei selbst. Die
 * eingecheckte Datei kommt mit dem Image, im Browser fragt nichts nach außen. Datenstand (Last-Modified der Quelle) und
 * SHA-256 von DE.zip schreibt es nach scripts/plz-orte/quelle.json, damit jede Fassung nachvollziehbar bleibt.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const QUELLE = "https://download.geonames.org/export/zip/DE.zip";

/** Der Zielort der Liste */
export const zielDatei = fileURLToPath(new URL("../../apps/web/src/lib/plz-orte-de.json", import.meta.url));
/** Datenstand und Prüfsumme der Quelle, aus der die eingecheckte Liste stammt */
export const quellDatei = fileURLToPath(new URL("./quelle.json", import.meta.url));

/**
 * Zeilen der DE.txt zu einem Objekt PLZ → Orte. Zeilen mit weniger als zwölf Spalten fallen weg. Hat eine PLZ Zeilen mit
 * Genauigkeit, zählen nur die; sonst die Namen, die nach einem Ort aussehen (Kopf der Datei).
 */
export function plzOrteAusZeilen(zeilen: readonly string[]): Record<string, string[]> {
  const jePlz: Record<string, { genau: Set<string>; ungenau: Set<string>; raster: Set<string> }> = {};
  for (const zeile of zeilen) {
    const spalten = zeile.split("\t");
    if (spalten.length < 12) continue;
    const [plz, ort] = [spalten[1]!, schreibweise(spalten[2]!)];
    if (!plz || !ort) continue;
    jePlz[plz] ??= { genau: new Set(), ungenau: new Set(), raster: new Set() };
    if (spalten[11] !== "") jePlz[plz].genau.add(ort);
    else if (aufBogenminuten(spalten[9]!) && aufBogenminuten(spalten[10]!)) jePlz[plz].raster.add(ort);
    else jePlz[plz].ungenau.add(ort);
  }
  const bekannt = new Set(Object.values(jePlz).flatMap((eintrag) => [...eintrag.genau].map(grundname)));
  return Object.fromEntries(
    Object.keys(jePlz)
      .sort()
      .map((plz) => {
        const { genau, ungenau, raster } = jePlz[plz]!;
        const namen = genau.size > 0 ? [...genau] : [...raster, ...[...ungenau].filter((ort) => bekannt.has(grundname(ohneDoppelung(ort))))];
        const eindeutig = new Set(namen.map(ohneDoppelung));
        return [plz, [...eindeutig].sort((a, b) => a.localeCompare(b, "de"))] as const;
      })
      .filter(([, namen]) => namen.length > 0),
  );
}

/** Datenstand und Prüfsumme einer heruntergeladenen DE.zip, für scripts/plz-orte/quelle.json */
export function quellenvermerk(zip: Uint8Array, lastModified: string | null): { quelle: string; stand: string | null; sha256: string } {
  const stand = lastModified ? new Date(lastModified).toISOString() : null;
  return { quelle: QUELLE, stand, sha256: createHash("sha256").update(zip).digest("hex") };
}

/** Name ohne Zusatz nach „/“, „(“ oder „,“: „Frankenberg/Sachsen“ → „Frankenberg“, „Mühlberg (Elbe)“ → „Mühlberg“ */
function grundname(ort: string): string {
  return ort.split(/[/(,]/)[0]!.trim();
}

/** Grad mit vier Stellen, die eine ganze Bogenminute sind: 48,25 (48° 15′) und 8,4667 (8° 28′) ja, 51,4092 nicht */
function aufBogenminuten(grad: string): boolean {
  const minuten = Number(grad) * 60;
  return grad !== "" && Number.isFinite(minuten) && Math.abs(minuten - Math.round(minuten)) < 0.0035;
}

/** Umlaute repariert, Leerraum und Schrägstrich ohne Leerzeichen: „Thalheim / Erzgebirge“ → „Thalheim/Erzgebirge“ */
function schreibweise(ort: string): string {
  return umlaute(ort.trim()).replace(/\s*\/\s*/g, "/");
}

/** GeoNames führt einzelne Namen als UTF-8-Bytes in Latin-1 gelesen („KÃ¶ln“); zurück zur richtigen Schreibweise */
function umlaute(ort: string): string {
  if (!/[ÃÂ]/.test(ort)) return ort;
  const repariert = Buffer.from(ort, "latin1").toString("utf8");
  return repariert.includes("\uFFFD") ? ort : repariert;
}

/** „Rehfelde Rehfelde“ und „Nienburg (Weser) Nienburg (Weser)“ sind GeoNames-Schreibweise für den Ortsteil im gleichnamigen Ort */
function ohneDoppelung(ort: string): string {
  const woerter = ort.split(" ");
  const haelfte = woerter.slice(0, woerter.length / 2).join(" ");
  return woerter.length % 2 === 0 && ort === `${haelfte} ${haelfte}` ? haelfte : ort;
}

async function main() {
  const arbeitsbereich = mkdtempSync(join(tmpdir(), "plz-orte-"));
  try {
    const zip = join(arbeitsbereich, "DE.zip");
    const antwort = await fetch(QUELLE);
    if (!antwort.ok) throw new Error(`GeoNames antwortet mit ${antwort.status}: ${QUELLE}`);
    const inhalt = new Uint8Array(await antwort.arrayBuffer());
    writeFileSync(zip, inhalt);
    const entpacken = spawnSync("unzip", ["-o", "-q", zip, "DE.txt", "-d", arbeitsbereich], { encoding: "utf8" });
    if (entpacken.status !== 0) throw new Error(`unzip fehlt oder schlägt fehl: ${entpacken.stderr}`);
    const zeilen = readFileSync(join(arbeitsbereich, "DE.txt"), "utf8").split("\n").filter(Boolean);
    const orte = plzOrteAusZeilen(zeilen);
    const vorher: Record<string, string[]> = existsSync(zielDatei) ? JSON.parse(readFileSync(zielDatei, "utf8")) : {};
    const entfallen = Object.keys(vorher).filter((plz) => !orte[plz]);
    mkdirSync(join(zielDatei, ".."), { recursive: true });
    writeFileSync(zielDatei, `${JSON.stringify(orte, null, 2)}\n`);
    const plzZahl = Object.keys(orte).length;
    const ortZahl = Object.values(orte).flat().length;
    const vermerk = { ...quellenvermerk(inhalt, antwort.headers.get("last-modified")), plz: plzZahl, orte: ortZahl };
    writeFileSync(quellDatei, `${JSON.stringify(vermerk, null, 2)}\n`);
    const format = spawnSync("bunx", ["biome", "format", "--write", zielDatei, quellDatei], { encoding: "utf8" });
    if (format.status !== 0) throw new Error(`Biome formatiert die Datei nicht: ${format.stderr}`);
    console.log(`plz-orte-de.json geschrieben: ${plzZahl} PLZ, ${ortZahl} Orte, Stand ${vermerk.stand}, SHA-256 ${vermerk.sha256}.`);
    // Eine PLZ, die vorher einen Vorschlag hatte, verschwindet selten zu Recht (#2393): vor dem Merge ansehen
    if (entfallen.length > 0) console.log(`Entfallen gegenüber der vorigen Liste (${entfallen.length}): ${entfallen.sort().join(", ")}`);
  } finally {
    rmSync(arbeitsbereich, { recursive: true, force: true });
  }
}

if (import.meta.main) await main();
