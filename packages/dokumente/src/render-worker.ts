/**
 * Render-Prozess: kompiliert Vorlagen zu SVG, nimmt Aufträge per IPC an und bleibt für schnelles Tippen warm. Läuft
 * getrennt von der App, damit eine lange Vorlage sie nicht blockiert; beendet wird er von render-client.ts.
 */
import { join } from "node:path";
import type { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import type { RenderRequest, RenderResponse, RenderedSheet } from "./render-protocol.ts";
import { createCompiler, exportPdf } from "./typst-compiler.ts";

let current: { key: string; typst: NodeCompiler } | undefined;
/**
 * Eigene Schriften (#1376), die der Prozess schon bekommen hat; danach schickt render-client.ts nur noch sha256.
 * Die Liste wächst bis zum Ende des Prozesses (Leerlauf nach 5 Minuten), gelöschte Schriften bleiben bis dahin.
 */
const fonts = new Map<string, Buffer>();

/** Ein Compiler je Projektwurzel und Satz eigener Schriften; Typst nimmt Schriften nur beim Anlegen */
function compilerFor(workspace: string, requested: RenderRequest["fonts"]): NodeCompiler {
  for (const { sha256, base64 } of requested) if (base64 !== undefined) fonts.set(sha256, Buffer.from(base64, "base64"));
  const shas = requested.map((font) => font.sha256).sort();
  const key = [workspace, ...shas].join("\n");
  if (current?.key !== key) {
    const blobs = shas.map((sha256) => fonts.get(sha256) ?? missing(sha256));
    current = { key, typst: createCompiler(workspace, blobs) };
  }
  return current.typst;
}

function missing(sha256: string): never {
  throw new Error(`Die Schrift ${sha256.slice(0, 12)} fehlt im Render-Prozess.`);
}

/** So meldet Typst eine Schriftfamilie, die es nicht kennt; den Namen in Kleinbuchstaben */
const UNKNOWN_FONT = /^unknown font family: (.+)$/;

function missingFonts(typst: NodeCompiler, warnings: ReturnType<ReturnType<NodeCompiler["compile"]>["takeWarnings"]>): string[] {
  const diagnostics: { message?: unknown }[] = warnings ? typst.fetchDiagnostics(warnings) : [];
  const names = diagnostics
    .flatMap(({ message }) => (typeof message === "string" ? [UNKNOWN_FONT.exec(message)?.[1]] : []))
    .filter((name) => name !== undefined);
  return [...new Set(names)];
}

/** Typst nennt nur die Gesamthöhe; alle Seiten eines Belegs sind gleich groß */
function pageSize(svg: string, pages: number): { width: number; height: number } {
  const [, width, height] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg) ?? [];
  return { width: Number(width), height: Number(height) / pages };
}

/** Kompiliert und gibt das SVG oder, mit pdf, das PDF/A-3b als Base64 zurück */
function render({ workspace, main, data, files, pdf, query, fonts: requested }: RenderRequest): RenderedSheet | string {
  const started = performance.now();
  const typst = compilerFor(workspace, requested);
  const shadows = files.map(({ name, base64 }) => [join(workspace, name), Buffer.from(base64, "base64")] as const);
  for (const [path, bytes] of shadows) typst.mapShadow(path, bytes);
  try {
    const result = typst.compile({ mainFilePath: main, inputs: { data: JSON.stringify(data) } });
    const document = result.result;
    if (result.hasError() || !document) {
      const error = result.takeError();
      throw new Error(JSON.stringify(error ? typst.fetchDiagnostics(error) : []));
    }
    if (pdf) {
      const bytes = exportPdf(typst, document, pdf.date);
      typst.evictCache(10);
      return Buffer.from(bytes).toString("base64");
    }
    const svg = typst.svg(document);
    const pages = document.numOfPages;
    const missing = missingFonts(typst, result.takeWarnings());
    const found = query === undefined ? {} : { found: typst.query(document, { selector: query }) as NonNullable<RenderedSheet["found"]> };
    typst.evictCache(10);
    return { svg, pages, ...pageSize(svg, pages), ms: Math.round(performance.now() - started), missingFonts: missing, ...found };
  } finally {
    for (const [path] of shadows) typst.unmapShadow(path);
  }
}

process.on("message", (request: RenderRequest) => {
  let response: RenderResponse;
  try {
    const result = render(request);
    response = typeof result === "string" ? { id: request.id, ok: true, pdf: result } : { id: request.id, ok: true, sheet: result };
  } catch (error) {
    response = { id: request.id, ok: false, message: error instanceof Error ? error.message : String(error) };
  }
  process.send!(response);
});

// Ohne Elternprozess gibt es niemanden mehr, der Aufträge schickt
process.on("disconnect", () => process.exit(0));
