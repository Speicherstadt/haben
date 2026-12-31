import type { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import { expect, it, vi } from "vitest";
import { compileTo } from "./typst-compiler.ts";

it("ein gescheiterter Versuch bleibt nicht im Zwischenspeicher von Typst", () => {
  const evictCache = vi.fn();
  const typst = { compile: () => ({ result: null, hasError: () => true, takeError: () => null }), evictCache } as unknown as NodeCompiler;
  expect(() => compileTo(typst, "vorlage.typ", {}, 3, () => "gesetzt")).toThrow("[]");
  expect(evictCache).toHaveBeenCalledExactlyOnceWith(3);
});
