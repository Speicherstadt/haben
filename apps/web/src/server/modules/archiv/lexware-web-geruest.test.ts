import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";

/*
 * Das Gerüst des Lexware-Skripts aus apps/web/public: Es läuft als Skript im lockeren Modus wie in der Konsole.
 * Den Ablauf mit Daten prüfen lexware-web.test.ts und lexware-web-ausgelassen.test.ts.
 */

const SCRIPT = readFileSync(new URL("../../../../public/lexware-sicherung.js", import.meta.url), "utf8");

/** Fremde Seite: Das Skript bekommt nur, was die Konsole ihm gibt; `fetch` zählt die Abrufe */
function runOnHost(hostname: string) {
  const fetched: string[] = [];
  const context = createContext({
    location: { hostname, origin: `https://${hostname}` },
    fetch: async (path: string) => {
      fetched.push(String(path));
      throw new Error("kein Netz");
    },
    console: { log: () => {} },
    TextEncoder,
    setTimeout: (fn: () => void) => fn(),
  });
  const keys = Object.keys(context);
  const result: Promise<unknown> = runInContext(SCRIPT, context);
  return { context, keys, fetched, result: Promise.resolve(result) };
}

describe("lexware-sicherung.js: Gerüst", () => {
  it("lehnt eine fremde Adresse mit abgelehnter Promise ab, ohne etwas abzurufen", async () => {
    for (const hostname of ["example.com", "evil-app.lexware.de", "app.lexware.de.evil.com"]) {
      const run = runOnHost(hostname);
      await expect(run.result).rejects.toThrow("Bitte in app.lexware.de ausführen");
      expect(run.fetched).toEqual([]);
    }
  });

  it("nimmt app.lexware.de und app.lexoffice.de an", async () => {
    for (const hostname of ["app.lexware.de", "app.lexoffice.de"]) {
      const run = runOnHost(hostname);
      await run.result.catch(() => {});
      expect(run.fetched.length).toBeGreaterThan(0);
    }
  });

  it("legt nichts auf die Seite: keine Hilfsfunktion als Globale, auch beim zweiten Einfügen", async () => {
    const run = runOnHost("example.com");
    await run.result.catch(() => {});
    expect(Object.keys(run.context).sort()).toEqual([...run.keys].sort());
    await Promise.resolve(runInContext(SCRIPT, run.context)).catch(() => {});
    expect(Object.keys(run.context).sort()).toEqual([...run.keys].sort());
  });
});
