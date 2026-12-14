import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

/*
 * Die Regel steht in neuer-tab-nur-ueber-baustein.grit und läuft mit `bun run lint` (biome.jsonc, plugins). Hier wird sie an
 * kleinen Beispielen geprüft: Biome liest die Datei im Repo, weil es Plugins nur dort mit der Konfiguration lädt.
 */

const root = fileURLToPath(new URL("../..", import.meta.url));
const probe = fileURLToPath(new URL(`zz-probe-${process.pid}.tsx`, import.meta.url));

afterAll(() => rmSync(probe, { force: true }));

/** Meldungen der Regeln für diesen Quelltext: Zahl der Fehler im Ergebnis von `biome lint` */
function findings(source: string): number {
  writeFileSync(probe, `export const A = () => (\n  <>\n    ${source}\n  </>\n);\n`);
  const result = spawnSync("bun", ["--bun", "biome", "lint", "--only=plugin", probe], { cwd: root, encoding: "utf8", timeout: 60_000 });
  return Number(/Found (\d+) error/.exec(`${result.stdout}${result.stderr}`)?.[1] ?? 0);
}

describe("Links in einen neuen Tab nur über NewTabLink", () => {
  it.each([
    ['<a href="https://haben.app/" target="_blank" rel="noreferrer">Doku</a>', "Link mit Inhalt"],
    ["<a href={url} target='_blank' />", "einfache Anführungszeichen, selbstschließend"],
    ['<a href={url} target={"_blank"}>Doku</a>', "als Ausdruck"],
    ['<a\n      href={url}\n      target="_blank"\n      rel="noreferrer"\n    >\n      Doku\n    </a>', "Attribute über mehrere Zeilen"],
    ['<Link to="/kontakte/$id" params={{ id }} target="_blank">Kontakt</Link>', "Link des Routers"],
    ['<form target="_blank" noValidate />', "Formular"],
  ])("meldet %s (%s)", (source) => {
    expect(findings(source)).toBe(1);
  });

  it.each([
    ['<NewTabLink href="https://haben.app/">Doku</NewTabLink>', "über den Baustein"],
    ['<a href="/rechnungen">Rechnungen</a>', "Link im selben Tab"],
    ['<a href={url} target="_self">Doku</a>', "anderes Ziel"],
    ['<p>target="_blank" steht nur im Text</p>', "nur im Inhalt"],
    ['<button type="button" data-target="_blank">Ziel</button>', "Datenattribut mit target im Namen"],
    ["<a href={url} title=\"target='_blank'\">Doku</a>", "target nur im Wert eines anderen Attributs"],
  ])("lässt %s zu (%s)", (source) => {
    expect(findings(source)).toBe(0);
  });
});
