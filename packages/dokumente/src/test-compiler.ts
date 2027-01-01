import { join } from "node:path";
import type { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import { compileTo, createCompiler, exportPdf, KEEP_PDF, PACKAGE_DIR } from "./typst-compiler.ts";

/* Für Tests: Vorlagen im eigenen Prozess setzen. Die App nimmt setzeVorlage (satz.ts), sonst nähme ein Abbruch von Typst sie mit */

let compiler: NodeCompiler | undefined;

/** Ein Compiler für die mitgelieferten Vorlagen, für alle Tests einer Datei */
export function getCompiler(): NodeCompiler {
  compiler ??= createCompiler(join(PACKAGE_DIR, "templates"));
  return compiler;
}

export function compileWith(typst: NodeCompiler, template: string, data: unknown, date: string, label: string): Uint8Array {
  try {
    return compileTo(typst, template, data, KEEP_PDF, (document) => exportPdf(typst, document, date));
  } catch (error) {
    throw new Error(`${label} konnte nicht erzeugt werden: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
