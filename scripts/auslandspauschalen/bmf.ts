/**
 * Liest die Übersicht der Pauschbeträge für Verpflegungsmehraufwendungen im Ausland aus dem jährlichen BMF-Schreiben
 * „Steuerliche Behandlung von Reisekosten und Reisekostenvergütungen bei betrieblich und beruflich veranlassten
 * Auslandsreisen ab 1. Januar <Jahr>“ und schreibt sie als JSON für `packages/core/src/auslandspauschalen.ts`.
 * Übernommen werden je Land oder Ort die beiden Verpflegungspauschalen in Cent; die Pauschbeträge für
 * Übernachtungskosten nicht, weil sie nur für die Erstattung durch den Arbeitgeber gelten (Text des Schreibens,
 * R 4.12 Abs. 2 und 3 EStR).
 *
 * Das PDF gibt es beim BMF (bundesfinanzministerium.de, BMF-Schreiben, Lohnsteuer) und als Kopie beim Bayerischen
 * Landesamt für Steuern (lfst.bayern.de, Auslandssachverhalte); beide Dateien sind dasselbe Schreiben. Braucht
 * `pdftotext` aus poppler. Aufruf:
 *   bun scripts/auslandspauschalen/bmf.ts <Schreiben.pdf> packages/core/src/auslandspauschalen/<Jahr>.json
 *
 * Die Tabelle hat je Zeile Land oder Ort und drei Beträge. Ein Land mit Orten steht allein in einer Zeile, seine Orte
 * folgen mit Gedankenstrich und enden mit „im Übrigen“. Lange Namen brechen in die nächste Zeile um, auch über einen
 * Seitenwechsel; eine Zeile ohne Beträge setzt deshalb den Namen davor fort, außer sie beginnt ein neues Land.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

export interface AuslandsZeile {
  land: string;
  /** Ort innerhalb des Landes, „im Übrigen“ für den Rest des Landes; fehlt bei Ländern ohne Orte */
  ort?: string;
  /** Pauschale bei 24 Stunden Abwesenheit, in Cent */
  ganztag: number;
  /** Pauschale für An- und Abreisetag und mehr als 8 Stunden, in Cent */
  teil: number;
}

const ZEILE = /^(.*?)\s{2,}(\d+)\s+(\d+)\s+(\d+)$/;
const STRICH = /^[–-]\s*/;
const name = (s: string) => s.replace(/\s+/g, " ").trim();

/** Die Zeilen der Übersicht aus dem Text von `pdftotext -layout`, dazu das Jahr aus ihrem Titel */
export function parseUebersicht(text: string): { ab: number; zeilen: AuslandsZeile[] } {
  const ab = Number(/Übersicht über die ab 1\. Januar (\d{4}) geltenden/.exec(text)?.[1]);
  if (!ab) throw new Error("Titel „Übersicht über die ab 1. Januar <Jahr> geltenden …“ nicht gefunden");
  const tabelle = tabellenZeilen(text.split("\n").map((l) => l.trim()));
  const { zeilen, offen } = tabelle.reduce<Stand>((stand, line, i) => zeileLesen(stand, line, tabelle[i + 1] ?? ""), { zeilen: [], offen: "", land: "" });
  if (offen) throw new Error(`Name ohne Beträge am Ende: ${offen}`);
  for (const z of zeilen) if (!(z.ganztag > z.teil && z.teil > 0)) throw new Error(`Unplausible Beträge: ${JSON.stringify(z)}`);
  return { ab, zeilen };
}

interface Stand {
  zeilen: AuslandsZeile[];
  /** Name ohne Beträge: ein Land mit Orten oder der Anfang eines umgebrochenen Namens */
  offen: string;
  /** Land der Orte mit Gedankenstrich */
  land: string;
}

/** Eine Zeile der Tabelle; `naechste` entscheidet, ob eine Zeile ohne Beträge den Namen davor fortsetzt */
function zeileLesen(stand: Stand, line: string, naechste: string): Stand {
  const { zeilen, offen, land } = stand;
  const m = ZEILE.exec(line);
  const letzte = zeilen.at(-1);
  const davor = zeilen.slice(0, -1);
  if (m) {
    const [, text, g, t] = m as unknown as [string, string, string, string];
    const betraege = { ganztag: Number(g) * 100, teil: Number(t) * 100 };
    if (!STRICH.test(text)) return { zeilen: [...zeilen, { land: name(`${offen} ${text}`), ...betraege }], offen: "", land: "" };
    const ortLand = offen || land;
    if (!ortLand) throw new Error(`Ort ohne Land: ${line}`);
    return { zeilen: [...zeilen, { land: ortLand, ort: name(text.replace(STRICH, "")), ...betraege }], offen: "", land: ortLand };
  }
  if (STRICH.test(line)) throw new Error(`Ort ohne Beträge: ${line}`);
  if (offen) return { ...stand, offen: `${offen} ${line}` };
  if (letzte?.ort && letzte.ort !== "im Übrigen") return { ...stand, zeilen: [...davor, { ...letzte, ort: name(`${letzte.ort} ${line}`) }] };
  if (letzte && !letzte.ort && istLand(naechste)) return { ...stand, zeilen: [...davor, { ...letzte, land: name(`${letzte.land} ${line}`) }] };
  return { ...stand, offen: line };
}

/** Ein Land mit Beträgen: Folgt es auf eine Zeile ohne Beträge, gehört diese zum Namen davor */
const istLand = (line: string) => ZEILE.test(line) && !STRICH.test(line);

/** Die Zeilen der Tabelle mit Inhalt, ohne Seitenkopf, Leerzeilen und Seitenzahlen */
function tabellenZeilen(lines: string[]): string[] {
  return lines.reduce<{ inTabelle: boolean; zeilen: string[] }>(
    (stand, line) => {
      if (line.startsWith("Übersicht über die ab")) return { inTabelle: false, zeilen: stand.zeilen };
      if (/^€\s+€\s+€$/.test(line)) return { inTabelle: true, zeilen: stand.zeilen };
      if (!stand.inTabelle || line === "" || /^\d+$/.test(line)) return stand;
      return { inTabelle: true, zeilen: stand.zeilen.concat(line) };
    },
    { inTabelle: false, zeilen: [] },
  ).zeilen;
}

if (import.meta.main) {
  const [pdf, out] = process.argv.slice(2);
  if (!pdf || !out) throw new Error("Aufruf: bun scripts/auslandspauschalen/bmf.ts <Schreiben.pdf> <Ausgabe.json>");
  const text = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" });
  const { ab, zeilen } = parseUebersicht(text);
  const sha256 = createHash("sha256").update(readFileSync(pdf)).digest("hex");
  writeFileSync(out, JSON.stringify({ ab, sha256, zeilen }));
  // Biome bricht die Liste um: eine Zeile der Übersicht je Zeile der Datei
  execFileSync("bun", ["--bun", "biome", "format", "--write", out], { stdio: "inherit" });
  console.log(`${out}: ab 1. Januar ${ab}, ${zeilen.length} Zeilen`);
}
