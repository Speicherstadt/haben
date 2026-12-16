import { describe, expect, it, vi } from "vitest";
import { keepAcrossReloads } from "./hot-reload.ts";

describe("keepAcrossReloads (#2291)", () => {
  it("legt im Dev-Server beim erneuten Auswerten der Datei keinen zweiten Pool an", () => {
    // Vite behält `import.meta.hot.data` für dieselbe Datei über das Neuladen hinweg
    const hot = { data: {} };
    const create = vi.fn(() => ({ pool: Symbol() }));
    const first = keepAcrossReloads(hot, "pool", create);
    expect(keepAcrossReloads(hot, "pool", create)).toBe(first);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("hält verschiedene Werte derselben Datei getrennt", () => {
    const hot = { data: {} };
    expect(keepAcrossReloads(hot, "pool", () => "pool")).toBe("pool");
    expect(keepAcrossReloads(hot, "sperre", () => "sperre")).toBe("sperre");
  });

  it("legt im Build und in Vitest (ohne import.meta.hot) bei jedem Aufruf einen eigenen Wert an", () => {
    const create = vi.fn(() => ({ pool: Symbol() }));
    expect(keepAcrossReloads(undefined, "pool", create)).not.toBe(keepAcrossReloads(undefined, "pool", create));
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("teilt nichts zwischen Dateien oder Umgebungen mit eigenen Daten", () => {
    const create = vi.fn(() => ({ pool: Symbol() }));
    expect(keepAcrossReloads({ data: {} }, "pool", create)).not.toBe(keepAcrossReloads({ data: {} }, "pool", create));
  });
});
