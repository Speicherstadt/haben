import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

/*
 * Jeder Workspace hat im Dev-Container ein eigenes Volume für node_modules: die von Haben in compose.yml, weitere
 * (etwa die Pakete eines Forks) in compose.override.yml, das Docker Compose von selbst dazunimmt. start.sh gibt jedes
 * dieser Volumes dem Benutzer bun, auch nach einem Neubau mit anderer UID; fehlt eins, scheitert bun install mit EACCES.
 */

const pfad = (datei: string) => new URL(`../../${datei}`, import.meta.url);
const lies = (datei: string) => (existsSync(pfad(datei)) ? readFileSync(pfad(datei), "utf8") : "");

const compose = lies("compose.yml") + lies("compose.override.yml");
const start = lies("deploy/dev/start.sh");

const ziele = [...compose.matchAll(/- node_modules\w*:(\/app\/\S*node_modules)$/gm)].map((m) => m[1]!);
const workspaces = ["apps", "packages"].flatMap((ordner) =>
  readdirSync(pfad(ordner), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => `/app/${ordner}/${e.name}/node_modules`),
);

// Der Teil von start.sh, der die Volumes ermittelt; /app und mountpoint werden im Test nachgestellt
const ermittle = /^modules=\/app\/node_modules\n[\s\S]*?^done\n/m.exec(start)?.[0];
const ordner = mkdtempSync(join(tmpdir(), "haben-start-"));
afterAll(() => rmSync(ordner, { recursive: true, force: true }));

const volumesLaut = (eingehaengt: string[], nurAufDemRechner: string[]) => {
  const app = join(ordner, "app");
  const bin = join(ordner, "bin");
  for (const dir of [...eingehaengt, ...nurAufDemRechner]) mkdirSync(join(app, dir), { recursive: true });
  mkdirSync(bin, { recursive: true });
  const punkte = eingehaengt.map((dir) => join(app, dir)).join(" ");
  writeFileSync(join(bin, "mountpoint"), `#!/bin/sh\ncase " ${punkte} " in *" $2 "*) exit 0;; esac\nexit 1\n`, { mode: 0o755 });
  const skript = `${ermittle!.replaceAll("/app/", `${app}/`)}printf '%s' "$modules"`;
  const ausgabe = execFileSync("sh", ["-c", skript], { env: { PATH: `${bin}:/usr/bin:/bin` }, encoding: "utf8" });
  return ausgabe.split(" ").map((dir) => dir.replace(app, "/app"));
};

describe("node_modules im Dev-Container", () => {
  it("hat für jeden Workspace ein Volume in compose.yml oder compose.override.yml", () => {
    expect(ziele).toEqual(expect.arrayContaining(["/app/node_modules", ...workspaces]));
  });

  it("start.sh nimmt die eingehängten node_modules, auch eines neuen Workspaces, und lässt die des Rechners in Ruhe", () => {
    expect(ermittle).toBeDefined();
    expect(volumesLaut(["apps/web/node_modules", "packages/neu/node_modules"], ["packages/rechner/node_modules"])).toEqual([
      "/app/node_modules",
      "/app/apps/web/node_modules",
      "/app/packages/neu/node_modules",
    ]);
  });
});
