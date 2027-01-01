import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CLI = fileURLToPath(new URL("./status-cli.ts", import.meta.url));

/** Nur Aufrufe, die vor jeder Datenbank enden: Argumente und Hilfe */
function habenStatus(args: string[]) {
  const { PATH, HOME, TMPDIR } = process.env;
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 30_000, env: { PATH, HOME, TMPDIR } });
}

describe("haben status: Argumente", () => {
  it.each([[["status", "foo"]], [["status", "--jsn"]], [["status", "--loeschen"]], [["status", "--help", "--loeschen"]]])(
    "lehnt %j mit Exit-Code 2 und der Hilfe ab",
    (args) => {
      const r = habenStatus(args);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("Aufruf: haben status [--json]");
      expect(r.stdout).toBe("");
    },
  );

  it.each([[["status", "--help"]], [["status", "-h"]], [["status", "--json", "--help"]]])("zeigt mit %j die Hilfe, Exit-Code 0", (args) => {
    const r = habenStatus(args);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Aufruf: haben status [--json]");
  });
});
