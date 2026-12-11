import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { type Allowed, allowedList } from "../altstellen/altstellen.ts";
import { entbehrlicheAltstellen, istTestcode, letDeklarationen, neueLet } from "./regel.ts";

/*
 * Prüft alle .ts, .tsx, .js und .mjs im Repository außer Testcode auf `let` (regel.ts). Läuft mit `bun run lint`: Fehler für neue
 * Stellen, die nicht in altstellen.json stehen, Hinweise ohne Abbruch.
 * `--aufraeumen` nimmt geräumte Stellen aus altstellen.json; `--erfassen` nimmt alle heutigen auf (nur bei der Einführung).
 */

const root = fileURLToPath(new URL("../..", import.meta.url));
const listFile = fileURLToPath(new URL("altstellen.json", import.meta.url));

// Erzeugtes und Abgelegtes wie in .gitignore; ohne git, weil im Dev-Container ein Worktree kein .git-Verzeichnis hat
const SKIP_DIRS = new Set([
  ".git",
  ".claude",
  ".cache",
  ".nitro",
  ".output",
  ".tanstack",
  ".vinxi",
  ".e2e-abzug",
  "coverage",
  "data",
  "dist",
  "drizzle",
  "node_modules",
  "playwright-report",
  "site",
  "test-results",
]);
const SKIP_FILES = /\.gen\.ts$/;
const SOURCE = /\.(ts|tsx|js|mjs)$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : sourceFiles(path);
    return entry.isFile() && SOURCE.test(entry.name) && !SKIP_FILES.test(entry.name) ? [path] : [];
  });
}

const found = Object.fromEntries(
  sourceFiles(root)
    .map((file) => relative(root, file).split(sep).join("/"))
    .filter((path) => !istTestcode(path))
    .map((path) => [path, letDeklarationen(path, readFileSync(join(root, path), "utf8"))]),
);
const allowed: Allowed = JSON.parse(readFileSync(listFile, "utf8"));

const write = (list: Allowed) => writeFileSync(listFile, `${JSON.stringify(list, null, 2)}\n`);

if (process.argv.includes("--erfassen")) {
  write(allowedList(found));
} else if (process.argv.includes("--aufraeumen")) {
  write(allowedList(found, allowed));
} else {
  for (const { file, message } of entbehrlicheAltstellen(found, allowed)) console.log(`Hinweis: ${file}  ${message}`);
  const errors = neueLet(found, allowed);
  for (const { file, message } of errors) console.error(`${file}  ${message}`);
  if (errors.length > 0) {
    console.error(`\nKein let: ${errors.length} neue \`let\`-Deklaration${errors.length === 1 ? "" : "en"}, nicht in altstellen.json`);
    process.exit(1);
  }
}
