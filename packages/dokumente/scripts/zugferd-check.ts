// Erzeugt die ZUGFeRD-PDFs aller Beispielrechnungen und prüft sie mit dem Mustang-Validator (PDF/A-3 mit veraPDF,
// dazu das eingebettete factur-x.xml gegen Schema und Schematron von Factur-X).
// Aufruf: MUSTANG_JAR=… bun scripts/zugferd-check.ts [ausgabeverzeichnis]
import { execFile } from "node:child_process";
import { linkSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { BEISPIELRECHNUNGEN } from "../src/beispielrechnungen.ts";
import { buildEInvoice } from "../src/xml.ts";

const run = promisify(execFile);
const jar = process.env.MUSTANG_JAR ?? "/var/tmp/mustang/Mustang-CLI.jar";
const outDir = process.argv[2] ?? join(tmpdir(), "haben-zugferd");
// Vier warme JVMs parallel (so viele Kerne hat der Runner); --action validateExpectValid prüft einen ganzen
// Unterordner in einer JVM, statt je PDF eine eigene JVM samt veraPDF und Schematron zu starten.
const PARALLEL = 4;

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "reports"), { recursive: true });

const files: { name: string; file: string }[] = [];
for (const [name, doc] of Object.entries(BEISPIELRECHNUNGEN)) {
  if (doc.format !== "zugferd") continue;
  const { pdf } = await buildEInvoice(doc);
  const file = join(outDir, `${name}.pdf`);
  writeFileSync(file, pdf);
  files.push({ name, file });
}
console.log(`${files.length} ZUGFeRD-PDFs in ${outDir}`);

/** Bericht eines einzelnen PDFs; Mustang meldet ein ungültiges PDF auch über den Exit-Code, maßgeblich ist der Bericht */
async function validateOne(file: string): Promise<string> {
  try {
    return (await run("java", ["-jar", jar, "--disable-file-logging", "--action", "validate", "--source", file], { maxBuffer: 64 * 1024 * 1024 })).stdout;
  } catch (error) {
    const { stdout, stderr } = error as { stdout?: string; stderr?: string };
    return stdout || stderr || String(error);
  }
}

/** Prüft einen Ordner in einer JVM; true nur wenn Mustang mit Exit 0 und „Overall test result: valid“ endet */
async function validateBatch(dir: string): Promise<boolean> {
  try {
    const { stdout } = await run("java", ["-jar", jar, "--disable-file-logging", "--action", "validateExpectValid", "--directory", dir], {
      maxBuffer: 64 * 1024 * 1024,
    });
    return /Overall test result:\s*valid\b/.test(stdout);
  } catch {
    return false;
  }
}

const batchesDir = join(outDir, "_batches");
const batches = Array.from({ length: Math.min(PARALLEL, files.length) }, () => [] as { name: string; file: string }[]);
for (const [i, entry] of files.entries()) batches[i % batches.length]!.push(entry);

const rejected = await (async () => {
  try {
    const counts = await Promise.all(
      batches.map(async (batch, i) => {
        const dir = join(batchesDir, String(i));
        mkdirSync(dir, { recursive: true });
        for (const { name, file } of batch) linkSync(file, join(dir, `${name}.pdf`));
        if (await validateBatch(dir)) {
          for (const { name } of batch) console.log(`GÜLTIG   ${name}`);
          return 0;
        }
        // Nur bei einem Befund im Stapel Einzelberichte je Datei sequenziell ziehen (höchstens PARALLEL JVMs gleichzeitig)
        const results: boolean[] = [];
        for (const { name, file } of batch) {
          const report = await validateOne(file);
          writeFileSync(join(outDir, "reports", `${name}.xml`), report);
          const valid = /<summary status="valid"\s*\/>/.test(report);
          console.log(`${valid ? "GÜLTIG  " : "UNGÜLTIG"} ${name}`);
          if (!valid) {
            for (const [message] of report.matchAll(/<(error|exception)\b[\s\S]*?<\/\1>/g)) console.log(`    ${message.replace(/\s+/g, " ")}`);
          }
          results.push(valid);
        }
        return results.filter((valid) => !valid).length;
      }),
    );
    return counts.reduce((sum, n) => sum + n, 0);
  } finally {
    rmSync(batchesDir, { recursive: true, force: true });
  }
})();

if (rejected > 0) {
  console.error(`${rejected} von ${files.length} PDFs ungültig; Berichte in ${join(outDir, "reports")}`);
  process.exit(1);
}
console.log("Alle PDFs gültig");
