import type { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import { expect, it, vi } from "vitest";
import { compileWith } from "./typst-compiler.ts";

it("ein gescheiterter Versuch bleibt nicht im Zwischenspeicher von Typst (#4418)", () => {
  const evictCache = vi.fn();
  const typst = { compile: () => ({ result: null, hasError: () => true, takeError: () => null }), evictCache } as unknown as NodeCompiler;
  expect(() => compileWith(typst, "vorlage.typ", {}, "2026-01-01", "Der Beleg")).toThrow("Der Beleg konnte nicht erzeugt werden");
  expect(evictCache).toHaveBeenCalledOnce();
});
