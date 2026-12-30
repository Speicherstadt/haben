import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  brauchtIsolation,
  gewichteNachMessung,
  gewichtFuer,
  istReinerMigrationstest,
  parseTeilAngabe,
  verteileDateien,
  warnungenNeueDateien,
} from "./test-teil.ts";

describe("Vitest-Teile nach Dauer (scripts/ci/test-teil.ts)", () => {
  it("ordnet jede Datei genau einem Teil zu und balanciert schwere Dateien aus", () => {
    const dateien = [
      { pfad: "a.test.ts", gewicht: 100 },
      { pfad: "b.test.ts", gewicht: 90 },
      { pfad: "c.test.ts", gewicht: 80 },
      { pfad: "d.test.ts", gewicht: 20 },
      { pfad: "e.test.ts", gewicht: 15 },
      { pfad: "f.test.ts", gewicht: 10 },
    ];
    const teile = verteileDateien(dateien, 3);
    expect(teile).toHaveLength(3);
    // Jede Datei genau einmal, keine Lücke, kein Duplikat
    expect(teile.flat().sort()).toEqual(dateien.map((d) => d.pfad).sort());
    // Die drei schwersten landen in getrennten Teilen
    expect(teile.map((t) => t[0])).toEqual(["a.test.ts", "b.test.ts", "c.test.ts"]);
    // Summen: 100+10=110, 90+15=105, 80+20=100
    const gewichte = Object.fromEntries(dateien.map((d) => [d.pfad, d.gewicht]));
    expect(teile.map((t) => t.reduce((sum, p) => sum + gewichte[p]!, 0))).toEqual([110, 105, 100]);
  });

  it("hält nur Tests für reine Migrationstests, die allein an Datenbank und Testhilfen hängen", () => {
    const pfad = "apps/web/src/server/db/migrate-beispiel.test.ts";
    const rein = 'import { it } from "vitest";\nimport { setupTestDb } from "../test-db.ts";\nimport { kopie } from "./test-migrationen-kopie.ts";';
    expect(istReinerMigrationstest(rein, pfad)).toBe(true);
    expect(istReinerMigrationstest(rein, "apps/web/src/server/db/siegel.test.ts")).toBe(false);
    expect(istReinerMigrationstest(rein, "apps/web/src/server/modules/lohn/migrate-beispiel.test.ts")).toBe(false);
    // Code der App, statisch wie dynamisch: Der Test muss bei jeder Änderung daran laufen
    for (const zeile of [
      'import { company } from "../modules/stammdaten/company.ts";',
      'const { list } = await import("../modules/lohn/index.ts");',
      'import "../storage.ts";',
      'import { x } from "@haben/dokumente";',
      'import type { Y } from "../../lib/y.ts";',
    ])
      expect(istReinerMigrationstest(`${rein}\n${zeile}`, pfad), zeile).toBe(false);
  });

  it("bewertet DB-Tests, echtePdf, Matrizen und Typst-Layout-Tests deutlich höher als reine Unit-Tests", () => {
    const unit = "import { it, expect } from 'vitest'; it('ok', () => expect(1).toBe(1));";
    const db = `${"it('fall', () => {});\n".repeat(4)}import { setupTestDb } from './test-db.ts';`;
    const dbPdf = `${db}\nsetupTestDb({ echtePdf: true });`;
    const dbMatrix = `${db}\nit.each([1, 2])('fall %s', () => {});`;
    expect(gewichtFuer(db)).toBeGreaterThan(gewichtFuer(unit) * 10);
    expect(gewichtFuer(dbPdf)).toBeGreaterThanOrEqual(gewichtFuer(db) * 2);
    expect(gewichtFuer(dbMatrix)).toBeGreaterThan(gewichtFuer(db));
    expect(gewichtFuer(unit, "packages/dokumente/src/layout-schema.test.ts")).toBeGreaterThan(gewichtFuer(unit) * 5);
  });

  it("erkennt Testdateien mit Mocks, Env-Schreibzugriffen oder eigener Umgebung für isolierte Ausführung", () => {
    expect(brauchtIsolation("const sql = await setupTestDb();")).toBe(false);
    // Reines Lesen von process.env (z. B. TEST_DATABASE_URL, CI) verlangt keine Isolation
    expect(brauchtIsolation("const url = process.env.TEST_DATABASE_URL;")).toBe(false);
    expect(brauchtIsolation("if (process.env.CI === 'true') expect(1).toBe(1);")).toBe(false);
    expect(brauchtIsolation("const { PATH, TMPDIR } = process.env;")).toBe(false);
    expect(brauchtIsolation("vi.mock('./x.ts', () => ({}));")).toBe(true);
    expect(brauchtIsolation("process.env.FOO = 'bar';")).toBe(true);
    expect(brauchtIsolation('process.env["FOO"] = "bar";')).toBe(true);
    expect(brauchtIsolation("process.env.FOO ??= 'bar';")).toBe(true);
    expect(brauchtIsolation("process.env.FOO ||= 'bar';")).toBe(true);
    expect(brauchtIsolation("process.env.FOO &&= 'bar';")).toBe(true);
    expect(brauchtIsolation("delete process.env.FOO;")).toBe(true);
    expect(brauchtIsolation("Object.assign(process.env, { FOO: 'bar' });")).toBe(true);
    expect(brauchtIsolation(`// ${"@vitest-"}environment jsdom`)).toBe(true);
    expect(brauchtIsolation("await setupTestDb({ freshDb: true });")).toBe(true);
    expect(brauchtIsolation("await pruefwertMail.runDuePruefwertMail(now);")).toBe(true);
    expect(brauchtIsolation('const { setEnableBankingClientFactory } = await import("./eb-zugang.ts");')).toBe(true);
    // Setzt process.env im Helfer mcp/test-bankabruf.ts, die Testdatei selbst nennt es nicht
    expect(brauchtIsolation("const t = bankabrufTest();")).toBe(true);
  });

  it("parst gültige Teilangaben und lehnt ungültige ab", () => {
    expect(parseTeilAngabe("2/3")).toEqual({ teil: 2, gesamt: 3 });
    expect(() => parseTeilAngabe("0/3")).toThrow();
    expect(() => parseTeilAngabe("4/3")).toThrow();
    expect(() => parseTeilAngabe("abc")).toThrow();
  });

  it("nimmt die gemessene Dauer und rechnet die Schätzung einer neuen Datei im Verhältnis der gemessenen um", () => {
    const geschaetzt = [
      { pfad: "a.test.ts", gewicht: 10 },
      { pfad: "b.test.ts", gewicht: 30 },
      { pfad: "neu.test.ts", gewicht: 20 },
    ];
    // Gemessen 4000 ms für geschätzt 40: 100 ms je Punkt der Schätzung
    expect(gewichteNachMessung(geschaetzt, { "a.test.ts": 3000, "b.test.ts": 1000, "weg.test.ts": 9 })).toEqual([
      { pfad: "a.test.ts", gewicht: 3000 },
      { pfad: "b.test.ts", gewicht: 1000 },
      { pfad: "neu.test.ts", gewicht: 2000 },
    ]);
    // Ohne Messung bleibt die Schätzung
    expect(gewichteNachMessung(geschaetzt, {})).toEqual(geschaetzt);
  });

  it("warnt nur bei neuen Dateien über 30 Sekunden, mit Pfad vom Wurzelordner", () => {
    const datei = (name: string, sekunden: number) => ({ name: `/repo/${name}`, startTime: 1_000, endTime: 1_000 + sekunden * 1000 });
    const bericht = [datei("neu-langsam.test.ts", 31), datei("neu-schnell.test.ts", 30), datei("bekannt.test.ts", 90)];
    const warnungen = warnungenNeueDateien(bericht, { "bekannt.test.ts": 80_000 }, "/repo");
    expect(warnungen).toHaveLength(1);
    expect(warnungen[0]).toMatch(/^::warning file=neu-langsam\.test\.ts::Neue Testdatei braucht 31 s/);
  });

  it("kennt aus vitest-laufzeiten.json Pfade, wie `vitest list` sie nennt", () => {
    const { dateien } = JSON.parse(readFileSync(new URL("./vitest-laufzeiten.json", import.meta.url), "utf8")) as { dateien: Record<string, number> };
    expect(Object.keys(dateien).length).toBeGreaterThan(1000);
    expect(dateien["scripts/ci/test-teil.test.ts"]).toBeTypeOf("number");
  });
});
