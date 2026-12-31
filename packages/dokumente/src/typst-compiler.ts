import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NodeCompiler, type NodeTypstDocument } from "@myriaddreamin/typst-ts-node-compiler";
import { withDisplayDocTitle } from "./fenstertitel.ts";

// Paketverzeichnis mit templates/ und fonts/; im gebündelten Server per HABEN_EINVOICE_DIR gesetzt.
export const PACKAGE_DIR = process.env.HABEN_EINVOICE_DIR ?? fileURLToPath(new URL("..", import.meta.url));
const FONT_FILES = [
  ...["IBMPlexSans", "IBMPlexSerif", "FiraSans", "Figtree", "Inter", "LibreFranklin", "Literata", "Lora", "NunitoSans"].flatMap((family) =>
    ["Regular", "Medium", "SemiBold", "Italic", "SemiBoldItalic"].map((style) => `${family}-${style}.ttf`),
  ),
  ...["Regular", "Medium", "Semibold", "It", "SemiboldIt"].map((style) => `SourceSans3-${style}.ttf`),
  // Display-Schrift des Layouts Atelier, nicht in der Auswahl der Gestaltung
  ...["Regular", "Medium", "SemiBold", "Italic", "SemiBoldItalic"].map((style) => `CormorantGaramond-${style}.ttf`),
];
const FONTS = FONT_FILES.map((file) => join(PACKAGE_DIR, "fonts", file));

let compiler: NodeCompiler | undefined;

/** Compiler mit den Schriften der Belege und eigenen (#1376); Typst liest nur Dateien unter workspace */
export function createCompiler(workspace: string, eigene: readonly Uint8Array[] = []): NodeCompiler {
  return NodeCompiler.create({
    workspace,
    fontArgs: [{ fontBlobs: [...FONTS.map((path) => readFileSync(path)), ...eigene.map((bytes) => Buffer.from(bytes))] }],
  });
}

/** Nur für Tests: Die App setzt nie selbst, sondern über setzeVorlage (satz.ts) im Render-Prozess */
export function getCompiler(): NodeCompiler {
  compiler ??= createCompiler(join(PACKAGE_DIR, "templates"));
  return compiler;
}

/** Bei PDFs genügt einer: Gemessen sind zehn nicht schneller, brauchen bei 1.000 Positionen aber 1,5 statt 0,8 GB */
export const KEEP_PDF = 1;
/** Die Vorschau setzt beim Tippen fast dasselbe Blatt immer wieder */
export const KEEP_PREVIEW = 10;

/** Übersetzt eine Vorlage und gibt weiter, was use aus dem Dokument macht; die Meldungen von Typst stehen als JSON im Fehler */
export function compileTo<T>(
  typst: NodeCompiler,
  main: string,
  data: unknown,
  /** Aus so vielen früheren Aufträgen behält Typst Zwischenergebnisse */
  keep: number,
  use: (document: NodeTypstDocument, result: ReturnType<NodeCompiler["compile"]>) => T,
): T {
  try {
    const result = typst.compile({ mainFilePath: main, inputs: { data: JSON.stringify(data) } });
    const document = result.result;
    if (result.hasError() || !document) {
      const error = result.takeError();
      throw new Error(JSON.stringify(error ? typst.fetchDiagnostics(error) : []));
    }
    return use(document, result);
  } finally {
    // Auch nach einem Fehler, sonst behält Typst jeden gescheiterten Versuch im Speicher
    typst.evictCache(keep);
  }
}

/** Setzt im eigenen Prozess; nur für Tests, siehe getCompiler */
export function compileWith(typst: NodeCompiler, template: string, data: unknown, date: string, label: string): Uint8Array {
  try {
    return compileTo(typst, template, data, KEEP_PDF, (document) => exportPdf(typst, document, date));
  } catch (error) {
    throw new Error(`${label} konnte nicht erzeugt werden: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

/**
 * Das PDF/A-3b eines übersetzten Dokuments, für den Render-Prozess: Zeitstempel aus dem Datum des Belegs,
 * damit dieselben Eingaben dasselbe PDF ergeben, und mit Titel im Fenster des PDF-Programms (fenstertitel.ts)
 */
export function exportPdf(typst: NodeCompiler, document: NodeTypstDocument, date: string): Uint8Array {
  const pdf = typst.pdf(document, { pdfStandard: "a-3b", creationTimestamp: Math.floor(Date.parse(`${date}T12:00:00Z`) / 1000) });
  return withDisplayDocTitle(new Uint8Array(pdf.buffer, pdf.byteOffset, pdf.byteLength));
}
