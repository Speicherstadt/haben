import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import * as produkt from "./produktname.ts";
import { tabTitel } from "./tab-titel.ts";

it("keine Route trägt Haben selbst in den Tab-Titel ein", () => {
  const routes = fileURLToPath(new URL("../routes/", import.meta.url));
  const treffer = readdirSync(routes, { recursive: true, encoding: "utf8" }).filter((pfad) => {
    if (!/\.tsx?$/.test(pfad)) return false;
    return /\btitle\s*:\s*["'`][^\n]*?\bHaben\b/.test(readFileSync(join(routes, pfad), "utf8"));
  });
  expect(treffer).toEqual([]);
});

it("behält Grundtitel und Titel aus geladenen Daten bei", () => {
  expect(tabTitel()).toBe("Haben");
  expect(tabTitel("Rechnung R-123 · Archiv")).toBe("Rechnung R-123 · Archiv · Haben");
});

it("ein anderer Produktname gilt für Titel, Navigation und Zugangsseiten", () => {
  const name = vi.spyOn(produkt, "produktname").mockReturnValue("Studio Nord");
  try {
    expect(tabTitel()).toBe("Studio Nord");
    expect(tabTitel("Übersicht")).toBe("Übersicht · Studio Nord");
    for (const datei of ["../routes/_app.tsx", "../components/AuthKarte.tsx"]) {
      expect(readFileSync(new URL(datei, import.meta.url), "utf8"), datei).toContain("{produktname()}");
    }
  } finally {
    name.mockRestore();
  }
});
