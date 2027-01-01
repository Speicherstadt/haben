import { execFile } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import { pdfData, templateInputs } from "./pdf.ts";
import { createRenderClient, renderWorkerEnv } from "./render-client.ts";
import { sampleDocument } from "./samples.ts";
import { lesbar } from "./test-pdf.ts";
import { TESTSCHRIFT_FAMILIE, testschrift } from "./testschrift.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

const templates = join(PACKAGE_DIR, "templates");
const workspace = mkdtempSync(join(tmpdir(), "haben-render-test-"));
const client = createRenderClient({ timeoutMs: 3_000 });

/** Läuft bis ins Zeitlimit. Verschachtelt, weil Typst bei range die ganze Liste anlegt: range(4000000000) belegt etwa 3 GB je Sekunde */
const ENDLOS = "#{ for i in range(100000) { for j in range(100000) { } } }";

afterAll(() => {
  client.close();
  rmSync(workspace, { recursive: true, force: true });
});

function vorlage(name: string, source: string) {
  writeFileSync(join(workspace, name), source);
  return { workspace, main: join(workspace, name), data: {}, files: [] };
}

describe("Render-Prozess", () => {
  it("setzt die Rechnungsvorlage als SVG mit Seitenzahl und Maßen", async () => {
    const data = templateInputs(pdfData(sampleDocument({})), {});
    const sheet = await client.render({ workspace: templates, main: join(templates, "rechnung.typ"), data, files: [] });
    expect(sheet.svg.startsWith("<svg")).toBe(true);
    expect(sheet.pages).toBe(1);
    expect(sheet.width).toBeCloseTo(596, 0);
    expect(sheet.height).toBeCloseTo(842, 0);
    expect(sheet.ms).toBeGreaterThanOrEqual(0);
  });

  it("zählt bei mehreren Seiten jede Seite und teilt die Höhe auf", async () => {
    const data = templateInputs(pdfData(sampleDocument({})), {}) as { lines: object[] };
    const lines = Array.from({ length: 60 }, (_, i) => ({ ...data.lines[0], pos: String(i + 1) }));
    const sheet = await client.render({ workspace: templates, main: join(templates, "rechnung.typ"), data: { ...data, lines }, files: [] });
    expect(sheet.pages).toBeGreaterThan(1);
    expect(sheet.height).toBeCloseTo(842, 0);
  });

  it("setzt dieselbe Vorlage auch als PDF/A-3b, mit dem Titel im Fenster (#2497)", async () => {
    const data = templateInputs(pdfData(sampleDocument({})), {});
    const pdf = await client.renderPdf({ workspace: templates, main: join(templates, "rechnung.typ"), data, files: [] }, "2026-10-02");
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe("%PDF-");
    expect(Buffer.from(pdf).toString("latin1")).toContain("pdfaid:part");
    expect((await lesbar(pdf)).fenstertitel).toBe(true);
  });

  it("liefert auf Wunsch die Elemente mit einem Label mit (#1472)", async () => {
    const job = vorlage("label.typ", '#metadata((logo: ("links", "rechts"))) <haben-layout>\nText');
    expect((await client.render({ ...job, query: "<haben-layout>" })).found).toMatchObject([{ func: "metadata", value: { logo: ["links", "rechts"] } }]);
    expect((await client.render({ ...job, query: "<fehlt>" })).found).toEqual([]);
    expect(await client.render(job)).not.toHaveProperty("found");
  });

  it("reicht Dateien nur für diesen Lauf an die Vorlage", async () => {
    const job = vorlage("datei.typ", '#read("notiz.txt")');
    await expect(client.render({ ...job, files: [{ name: "notiz.txt", base64: Buffer.from("hallo").toString("base64") }] })).resolves.toMatchObject({
      pages: 1,
    });
    await expect(client.render(job)).rejects.toThrow(/notiz\.txt|not found/i);
  });

  it("beendet eine zu lange Vorlage hart und rendert danach weiter", async () => {
    const lang = vorlage("lang.typ", ENDLOS);
    await expect(client.render(lang)).rejects.toThrow(/Zeitlimit/);
    await expect(client.render(vorlage("kurz.typ", "Hallo"))).resolves.toMatchObject({ pages: 1 });
  }, 15_000);

  it("beendet eine Vorlage über der Speichergrenze und rendert danach weiter", async () => {
    const knapp = createRenderClient({ timeoutMs: 5_000, maxMemoryBytes: 250 * 1024 * 1024 });
    try {
      // Endlich, damit der Test auch ohne die Grenze nur rund 0,5 GB belegt
      await expect(knapp.render(vorlage("speicher.typ", "#{ let a = range(15000000); a.len() }"))).rejects.toThrow(/Speicherlimit/);
      await expect(knapp.render(vorlage("speicher-danach.typ", "Hallo"))).resolves.toMatchObject({ pages: 1 });
      // Auch im schon benutzten Prozess endet der Auftrag mit der Meldung
      await expect(knapp.render(vorlage("speicher2.typ", "#{ let a = range(15000001); a.len() }"))).rejects.toThrow(/Speicherlimit/);
    } finally {
      knapp.close();
    }
  }, 15_000);

  it("rechnet einem Auftrag den Speicher früherer Aufträge nicht an", async () => {
    // Behält je Auftrag 150 MB, wie der Cache von Typst Bilder früherer Aufträge, und nennt seinen Prozess
    const worker = join(workspace, "behaelt.ts");
    writeFileSync(
      worker,
      `const belegt = [];
process.on("message", ({ id }) => {
  belegt.push(Buffer.alloc(150 * 1024 * 1024, 1));
  setTimeout(() => process.send({ id, ok: true, sheet: { svg: String(process.pid), pages: belegt.length } }), 300);
});`,
    );
    const warm = createRenderClient({ workerPath: worker, maxMemoryBytes: 300 * 1024 * 1024 });
    try {
      const erster = await warm.render(vorlage("eins.typ", ""));
      const zweiter = await warm.render(vorlage("zwei.typ", ""));
      expect([erster.pages, zweiter.pages]).toEqual([1, 1]);
      expect(zweiter.svg).not.toBe(erster.svg);
    } finally {
      warm.close();
    }
  }, 15_000);

  it("arbeitet Aufträge hinter einem abgebrochenen ab", async () => {
    const lang = client.render(vorlage("lang2.typ", ENDLOS));
    const danach = client.render(vorlage("danach.typ", "Danach"));
    await expect(lang).rejects.toThrow(/Zeitlimit/);
    await expect(danach).resolves.toMatchObject({ pages: 1 });
  }, 15_000);

  it("liest keine Datei außerhalb der Projektwurzel", async () => {
    await expect(client.render(vorlage("passwd.typ", '#read("/etc/passwd")'))).rejects.toThrow();
    await expect(client.render(vorlage("hoch.typ", '#read("../geheim.txt")'))).rejects.toThrow();
  });

  it("lädt keine Pakete aus dem Netz und scheitert schnell", async () => {
    const started = Date.now();
    await expect(client.render(vorlage("paket.typ", '#import "@preview/cetz:0.3.4"'))).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_500);
  });

  it("setzt mit eigenen Schriften aus dem Auftrag und meldet Familien, die fehlen (#1376)", async () => {
    const fonts = [{ sha256: "testschrift-regular", base64: Buffer.from(testschrift()).toString("base64") }];
    const job = vorlage("schrift.typ", `#set text(font: "${TESTSCHRIFT_FAMILIE}")\nHallo\n#text(font: "Gibtsnicht")[Fehlt]`);
    const pdf = await client.renderPdf({ ...job, fonts }, "2026-10-02");
    expect(Buffer.from(pdf).toString("latin1")).toMatch(/\/BaseFont\s*\/[A-Z]{6}\+Testschrift/);
    expect((await client.render({ ...job, fonts })).missingFonts).toEqual(["gibtsnicht"]);
    // Ohne die Schrift im Auftrag kennt der Prozess sie nicht, auch wenn er sie vorher bekommen hat
    expect((await client.render(job)).missingFonts).toEqual(["testschrift a", "gibtsnicht"]);
  });

  it("schickt eigene Schriften nach einem Neustart des Prozesses wieder mit", async () => {
    const fonts = [{ sha256: "testschrift-neustart", base64: Buffer.from(testschrift()).toString("base64") }];
    const job = { ...vorlage("neustart.typ", `#set text(font: "${TESTSCHRIFT_FAMILIE}")\nHallo`), fonts };
    expect((await client.render(job)).missingFonts).toEqual([]);
    await expect(client.render(vorlage("lang3.typ", ENDLOS))).rejects.toThrow(/Zeitlimit/);
    expect((await client.render(job)).missingFonts).toEqual([]);
  }, 15_000);

  it("meldet einen Fehler in der Vorlage, ohne den Prozess zu verlieren", async () => {
    await expect(client.render(vorlage("kaputt.typ", "#nichtda"))).rejects.toThrow(/nichtda/);
    await expect(client.render(vorlage("gut.typ", "Gut"))).resolves.toMatchObject({ pages: 1 });
  });
});

describe("Umgebung des Render-Prozesses", () => {
  it("vererbt keine Geheimnisse der App und sperrt das Netz", () => {
    process.env.DATABASE_URL = "postgres://geheim";
    process.env.MASTER_KEY = "geheim";
    const env = renderWorkerEnv();
    expect(Object.keys(env)).not.toContain("DATABASE_URL");
    expect(Object.keys(env)).not.toContain("MASTER_KEY");
    expect(Object.values(env).join()).not.toContain("geheim");
    expect(env.HTTPS_PROXY).toBe("http://127.0.0.1:9");
    expect(env.https_proxy).toBe("http://127.0.0.1:9");
  });

  it("Angriff: Dateien, die jemand ins Temp-Verzeichnis gelegt hat, laufen im Render-Prozess nicht und setzen seine Umgebung nicht", async () => {
    const vorher = process.env.TMPDIR;
    const temp = mkdtempSync(join(tmpdir(), "haben-render-untergeschoben-"));
    const gelaufen = join(temp, "gelaufen");
    // Bun liest beides aus dem Verzeichnis, in dem es startet: bunfig.toml nennt Code, der zuerst läuft, .env setzt Variablen
    writeFileSync(join(temp, "bunfig.toml"), 'preload = ["./zuerst.ts"]\n');
    writeFileSync(join(temp, "zuerst.ts"), `require("node:fs").writeFileSync(${JSON.stringify(gelaufen)}, "");\n`);
    writeFileSync(join(temp, ".env"), "HABEN_TEST_UNTERGESCHOBEN=1\n");
    // Statt zu setzen, meldet dieser Worker die Namen seiner Umgebungsvariablen
    const worker = join(workspace, "umgebung-worker.js");
    writeFileSync(worker, 'process.on("message", ({ id }) => process.send({ id, ok: false, message: JSON.stringify(Object.keys(process.env)) }));\n');
    process.env.TMPDIR = temp;
    const melder = createRenderClient({ workerPath: worker });
    try {
      const namen = await melder.render(vorlage("umgebung.typ", "")).then(
        (): string[] => [],
        (error: Error) => JSON.parse(error.message) as string[],
      );
      expect(namen).toContain("PATH");
      expect({ gelaufen: existsSync(gelaufen), gesetzt: namen.includes("HABEN_TEST_UNTERGESCHOBEN") }).toEqual({ gelaufen: false, gesetzt: false });
    } finally {
      melder.close();
      if (vorher === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = vorher;
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it("Angriff: Das Home ohne Paket-Cache kann niemand anlegen, um dem Prozess dort Pakete oder Schriften unterzuschieben", () => {
    // Typst sucht dort Pakete und Schriften: Wer den Ordner anlegen kann, gibt sie jedem Layout ohne eigenen Paket-Cache
    const { HOME: home = "", XDG_CACHE_HOME, XDG_DATA_HOME } = renderWorkerEnv();
    expect(home).toMatch(/^\//);
    expect([XDG_CACHE_HOME, XDG_DATA_HOME]).toEqual([home, home]);
    expect(() => mkdirSync(home, { recursive: true })).toThrow();
  });

  it("Angriff: Im Paket-Cache eines Layouts legt Bun keinen übersetzten Code ab, den es beim nächsten Start von dort laden würde", async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), "haben-render-cache-"));
    const mitCache = createRenderClient({ cacheDir });
    try {
      await expect(mitCache.render(vorlage("cache.typ", "Hallo"))).resolves.toMatchObject({ pages: 1 });
      expect(readdirSync(cacheDir)).toEqual([]);
    } finally {
      mitCache.close();
      rmSync(cacheDir, { recursive: true, force: true });
    }
  });
});

describe("Ende ohne Aufträge", () => {
  it("hält den Prozess nicht auf, der ihn gestartet hat", async () => {
    // Ein Befehl wie „haben export“ endet nach dem letzten PDF, statt auf das Ende im Leerlauf zu warten
    const skript = join(workspace, "befehl.ts");
    const quelle = pathToFileURL(join(PACKAGE_DIR, "src", "render-client.ts")).href;
    const auftrag = JSON.stringify(vorlage("befehl.typ", "Hallo"));
    writeFileSync(
      skript,
      `import { createRenderClient } from ${JSON.stringify(quelle)};\nconsole.log((await createRenderClient({ idleMs: 60_000 }).render(${auftrag})).pages);\n`,
    );
    const { stdout } = await promisify(execFile)(process.execPath, [skript], { timeout: 10_000 });
    expect(stdout.trim()).toBe("1");
  }, 15_000);

  it("startet nach der Leerlaufzeit bei Bedarf neu", async () => {
    const kurz = createRenderClient({ idleMs: 50 });
    await kurz.render(vorlage("eins.typ", "Eins"));
    await new Promise((resolve) => setTimeout(resolve, 200));
    await expect(kurz.render(vorlage("zwei.typ", "Zwei"))).resolves.toMatchObject({ pages: 1 });
    kurz.close();
  });
});
