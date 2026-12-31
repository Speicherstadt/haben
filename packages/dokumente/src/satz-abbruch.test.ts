import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Bricht Typst selbst ab, fängt das kein try/catch. Eine eingebaute Vorlage darf den Prozess, der sie bestellt, trotzdem
 * nicht mitnehmen. Jeder Fall läuft deshalb in einem eigenen Prozess, sonst endete im Fehlerfall Vitest.
 */

const ordner = mkdtempSync(join(tmpdir(), "haben-satz-abbruch-"));
const skript = join(ordner, "beleg.ts");
const quelle = (datei: string) => JSON.stringify(pathToFileURL(join(PACKAGE_DIR, "src", datei)).href);

beforeAll(() =>
  writeFileSync(
    skript,
    `import { renderInvoicePdf } from ${quelle("pdf.ts")};
import { sampleDocument } from ${quelle("samples.ts")};
const [position, kunde] = JSON.parse(process.argv[2]);
const beleg = sampleDocument({});
const setze = async (doc) => {
  try {
    return (await renderInvoicePdf(doc)).length > 0 ? "PDF" : "leer";
  } catch (error) {
    return String(error.message);
  }
};
const ergebnis = await setze({
  ...beleg,
  buyer: { ...beleg.buyer, name: kunde ?? beleg.buyer.name },
  lines: beleg.lines.map((line) => ({ ...line, description: position ?? line.description })),
});
console.log(JSON.stringify({ ergebnis, danach: await setze(beleg) }));
process.exit(0);
`,
  ),
);
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

/** Was der Prozess meldet: das Ergebnis zum Beleg und danach das zu einem gewöhnlichen. Ohne Speicherabzug, er hätte mehrere GB */
async function imEigenenProzess(texte: { position?: string; kunde?: string }): Promise<{ ergebnis: string; danach: string } | { signal: string }> {
  const argument = JSON.stringify([texte.position ?? null, texte.kunde ?? null]);
  try {
    const { stdout } = await promisify(execFile)("/bin/sh", ["-c", 'ulimit -c 0 && exec "$@"', "sh", process.execPath, skript, argument], { cwd: ordner });
    return JSON.parse(stdout) as { ergebnis: string; danach: string };
  } catch (error) {
    return { signal: String((error as { signal?: string }).signal) };
  }
}

describe("Abbruch von Typst beim Setzen einer eingebauten Vorlage", () => {
  it.each([
    ["Position", { position: "\u05e9 \u302a".repeat(14) }],
    ["Kundenname", { kunde: "\u05e9 \u302a".repeat(13) }],
    ["Kundenname, andere Schrift", { kunde: "\u0628 \u20d9".repeat(10) }],
  ])("%s: scheitert mit einer Meldung, und der nächste Beleg gelingt", async (_name, texte) => {
    expect(await imEigenenProzess(texte)).toEqual({
      ergebnis: expect.stringMatching(/^Rechnungs-PDF konnte nicht erzeugt werden: Der Render-Prozess wurde unerwartet beendet\. .*Zeichen/),
      danach: "PDF",
    });
  });

  it("setzt einen gewöhnlichen Beleg", async () => {
    expect(await imEigenenProzess({})).toEqual({ ergebnis: "PDF", danach: "PDF" });
  });
});
