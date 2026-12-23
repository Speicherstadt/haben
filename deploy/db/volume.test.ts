import { mkdtempSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { pruefeVolume } from "./volume.ts";

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "haben-db-"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

it("erkennt ein frisches Volume mit lost+found und wartet auf die ausdrückliche Initialisierung", () => {
  mkdirSync(join(base, "lost+found"));
  expect(pruefeVolume(base).neu).toBe(true);
  expect(readdirSync(base)).toEqual(["lost+found"]);
});

it.each(["19", "PG_VERSION", ".angefangen"])("überdeckt keinen bestehenden Datenbestand mit %s", (name) => {
  writeFileSync(join(base, name), "Probe");
  expect(() => pruefeVolume(base)).toThrow("Vorhandener Datenbestand");
  expect(readdirSync(base)).toEqual([name]);
});

it("erkennt eine unvollständige Einrichtung und legt kein neues Abbild darüber", () => {
  mkdirSync(join(base, ".haben-luks"));
  expect(() => pruefeVolume(base)).toThrow();
  expect(readdirSync(join(base, ".haben-luks"))).toEqual([]);
});

it("folgt keinem fremden Pfad für das Abbild", () => {
  const ordner = join(base, ".haben-luks");
  mkdirSync(ordner);
  symlinkSync("/dev/null", join(ordner, "postgres.luks"));
  expect(() => pruefeVolume(base)).toThrow("Unerwarteter Pfad");
});

it.each([0, 8193])("lehnt ungültige Schlüsselplätze mit %i Bytes schon vor dem Öffnen ab", (size) => {
  const { ziel, datei, plaetze } = pruefeVolume(base);
  mkdirSync(ziel, { recursive: true });
  writeFileSync(datei, "");
  writeFileSync(plaetze, Buffer.alloc(size));
  expect(() => pruefeVolume(base)).toThrow("Ungültige Größe der Schlüsselplätze");
});
