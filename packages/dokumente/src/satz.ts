import { join } from "node:path";
import { createRenderClient, RenderAbbruch } from "./render-client.ts";
import type { RenderJob } from "./render-protocol.ts";
import type { Logo } from "./types.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Setzt die eingebauten Vorlagen, immer im Render-Prozess: Endet Typst unerwartet, scheitert nur dieser eine Auftrag. Ein
 * eigener Prozess neben dem der Vorschau, damit ein großes Kassenbuch die Editoren nicht aufhält.
 */

const TEMPLATES = join(PACKAGE_DIR, "templates");
const MINUTE = 60_000;
const GB = 1024 * 1024 * 1024;

/** Gemessen: ein Kassenbuch mit 5.000 Zeilen braucht 3 s und 1,5 GB, auf einem Viertel eines Kerns ein Mehrfaches der Zeit */
const renderer = createRenderClient({ timeoutMs: 2 * MINUTE, idleMs: MINUTE, maxMemoryBytes: 4 * GB });

const HINWEIS =
  "Das kann an ungewöhnlichen Zeichen in einem Text liegen, etwa in einem Namen oder einer Beschreibung. Bitte den Text ändern und es noch einmal versuchen.";

/** Eine Vorlage aus templates/ als PDF/A-3b; label steht vorn in der Meldung, files liegen nur für diesen Lauf neben der Vorlage */
export async function setzeVorlage(template: string, data: unknown, date: string, label: string, files: RenderJob["files"] = []): Promise<Uint8Array> {
  try {
    return await renderer.renderPdf({ workspace: TEMPLATES, main: join(TEMPLATES, template), data, files }, date);
  } catch (error) {
    const meldung = `${label} konnte nicht erzeugt werden: ${error instanceof Error ? error.message : String(error)}`;
    throw error instanceof RenderAbbruch ? new RenderAbbruch(`${meldung} ${HINWEIS}`, { cause: error }) : new Error(meldung, { cause: error });
  }
}

/** Ob Typst das Bild in ein PDF/A einbetten kann; CMYK und beschädigte Dateien scheitern erst dabei und verhinderten sonst jedes spätere PDF */
export async function embedsInPdf({ data, format }: Logo): Promise<boolean> {
  const file = `bildprobe.${format}`;
  try {
    await setzeVorlage("bildprobe.typ", { file }, "2026-01-01", "Die Bildprobe", [{ name: file, base64: Buffer.from(data).toString("base64") }]);
    return true;
  } catch {
    return false;
  }
}
