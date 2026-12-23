import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PROGRAMM, vorabUebersetzen } from "./aot.ts";

const lesen = (pfad: string) => readFileSync(new URL(`../../${pfad}`, import.meta.url), "utf8");

describe("Vorab übersetzter Server im Image (aot.ts)", () => {
  it("liegt dort, wo ihn der Entrypoint startet, und entsteht vor dem Zusammenstellen des Images", () => {
    // Der Entrypoint wechselt zuerst nach /app/apps/web
    const programm = lesen("deploy/entrypoint.sh").match(/--aot-program-file (\S+)/)?.[1];
    expect(join("apps/web", programm ?? "")).toBe(PROGRAMM);
    // laufzeit.ts kopiert apps/web/.output als Ganzes
    expect(lesen("Containerfile").replace(/\\\n/g, " ")).toMatch(/bun run build +&& bun scripts\/container\/aot\.ts +&& bun scripts\/container\/laufzeit\.ts/);
  });
});

describe("Vorab übersetzen (aot.ts)", () => {
  let ordner: string;
  /** Ein kleiner Server mit der Ordnung von .output: Er schreibt, was er sieht, als JSON auf stdout */
  const SERVER = `
import { readFileSync } from "node:fs";
import { wert } from "./_ssr/teil.mjs";
const vorab = globalThis.vorab ?? null;
const lies = (pfad) => { try { return readFileSync(new URL(pfad, import.meta.url), "utf8").trim(); } catch (fehler) { return fehler.code; } };
const { name } = await import("aussen-paket").catch(() => ({ name: "fehlt" }));
console.log(JSON.stringify({
  wert, aussen: name, statisch: lies("../public/datei.txt"), paket: JSON.parse(lies("../package.json")).name,
  bun: process.execPath, dotenv: process.env.AUS_DOTENV, vorab,
}));
`;
  const schreiben = (pfad: string, inhalt: string) => {
    const ziel = join(ordner, pfad);
    mkdirSync(join(ziel, ".."), { recursive: true });
    writeFileSync(ziel, inhalt);
    return ziel;
  };
  const uebersetzen = (programm: string, vorab?: string) =>
    vorabUebersetzen({
      ausgabe: join(ordner, ".output"),
      paketJson: join(ordner, "package.json"),
      ziel: join(ordner, programm),
      aussen: ["aussen-paket"],
      vorab,
    });
  const starten = (programm: string) => {
    const lauf = Bun.spawnSync([process.execPath, "--aot-program-file", join(ordner, programm)], {
      cwd: join(ordner, "lauf"),
      env: { PATH: process.env.PATH },
    });
    return { code: lauf.exitCode, fehler: lauf.stderr.toString(), gesehen: JSON.parse(lauf.stdout.toString() || "null") as unknown };
  };

  beforeAll(async () => {
    ordner = mkdtempSync(join(tmpdir(), "aot-"));
    schreiben("package.json", '{ "name": "haben" }');
    schreiben(".output/server/index.mjs", SERVER);
    schreiben(".output/server/_ssr/teil.mjs", "export const wert = 42;\n");
    schreiben(".output/public/datei.txt", "statisch\n");
    // Neben dem Programm, wie node_modules und .env im Arbeitsverzeichnis des Images
    schreiben("lauf/node_modules/aussen-paket/package.json", '{ "name": "aussen-paket", "main": "index.js" }');
    schreiben("lauf/node_modules/aussen-paket/index.js", 'exports.name = require("aussen-bindung").name;\n');
    // Wie die nativen Bindungen von Typst: ein Paket von außen, das ein weiteres über dessen `main` lädt
    schreiben("lauf/node_modules/aussen-bindung/package.json", '{ "name": "aussen-bindung", "main": "bindung.js" }');
    schreiben("lauf/node_modules/aussen-bindung/bindung.js", 'exports.name = "von außen";\n');
    schreiben("lauf/.env", "AUS_DOTENV=gelesen\n");
    await uebersetzen("server.aot");
  });
  afterAll(() => rmSync(ordner, { recursive: true, force: true }));

  it("bringt statische Dateien und die package.json mit und lädt Pakete mit nativer Bindung von außen", () => {
    expect(starten("server.aot")).toEqual({
      code: 0,
      fehler: "",
      gesehen: {
        wert: 42,
        aussen: "von außen",
        statisch: "statisch",
        paket: "haben",
        // Die Kindprozesse (ERiC, Belegvorschau, Satz der Belege) starten über process.execPath
        bun: process.execPath,
        dotenv: "gelesen",
        vorab: null,
      },
    });
  });

  it("lädt für die Ende-zu-Ende-Tests eine Datei ganz vor dem Server, auch wenn sie wartet; seine Pfade bleiben gleich", async () => {
    await uebersetzen(
      "vorab.aot",
      schreiben("vorab.ts", 'await new Promise((fertig) => setTimeout(fertig, 5));\n(globalThis as { vorab?: string }).vorab = "zuerst";\n'),
    );
    expect(starten("vorab.aot").gesehen).toMatchObject({ vorab: "zuerst", statisch: "statisch", paket: "haben" });
  });

  it.each([
    ["ein Paket fehlt", 'import "gibt-es-nicht";\n'],
    ["eine gelesene Datei nicht im Programm liegt", 'import { readFileSync } from "node:fs";\nreadFileSync(new URL("./daten.txt", import.meta.url));\n'],
  ])("bricht ab, wenn %s, und lässt kein unvollständiges Programm liegen", async (_fall, inhalt) => {
    schreiben("daten.txt", "neben der Quelle vorhanden\n");
    await expect(uebersetzen("fehlt.aot", schreiben("fehlt.ts", inhalt))).rejects.toThrow("ließ sich nicht vorab übersetzen");
    expect(existsSync(join(ordner, "fehlt.aot"))).toBe(false);
  });
});
