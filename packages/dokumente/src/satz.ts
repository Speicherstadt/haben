import { join } from "node:path";
import { createRenderClient, RenderLimitError, RenderProcessError } from "./render-client.ts";
import type { RenderJob } from "./render-protocol.ts";
import type { Logo } from "./types.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";
import { zeichenFehler } from "./zeichen-fehler.ts";

/*
 * Setzt die eingebauten Vorlagen, immer im Render-Prozess: Endet Typst unerwartet, scheitert nur dieser eine Auftrag. Ein
 * eigener Prozess neben dem der Vorschau, damit ein großes Kassenbuch die Editoren nicht aufhält. Der Bewirtungsbeleg hat
 * wegen seiner Fotos noch einen (modules/belege/bewirtungsbeleg.ts in apps/web) und nimmt von hier nur mitMeldung.
 */

const TEMPLATES = join(PACKAGE_DIR, "templates");
const MINUTE = 60_000;
const GB = 1024 * 1024 * 1024;

/** Gemessen: ein Kassenbuch mit 5.000 Zeilen braucht 3 s und 1,5 GB, auf einem Viertel eines Kerns ein Mehrfaches der Zeit */
const renderer = createRenderClient({ timeoutMs: 2 * MINUTE, idleMs: MINUTE, maxMemoryBytes: 4 * GB });

const UNGEWOEHNLICHE_ZEICHEN =
  "Das kann an ungewöhnlichen Zeichen in einem Text liegen, etwa in einem Namen oder einer Beschreibung. Bitte den Text ändern und es noch einmal versuchen.";
const ZU_UMFANGREICH = "Vielleicht ist das Dokument zu umfangreich. Ein kürzerer Zeitraum oder weniger Positionen können helfen.";

const meldungAus = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Der Nutzer sieht die Meldung statt einer Fehler-ID, sonst erführe der Betreiber nichts. Ohne Text aus dem Dokument */
const warne = (label: string, error: RenderProcessError) => console.warn(`${label} nicht gesetzt: ${error.message}`);

/** Macht aus einem Fehler beim Setzen eine Meldung mit label davor; endete der Prozess, nennt sie die wahrscheinliche Ursache */
export async function mitMeldung<T>(label: string, setzen: () => Promise<T>): Promise<T> {
  try {
    return await setzen();
  } catch (error) {
    const meldung = `${label} konnte nicht erzeugt werden: ${meldungAus(error)}`;
    if (!(error instanceof RenderProcessError)) throw new Error(meldung, { cause: error });
    warne(label, error);
    throw new RenderProcessError(`${meldung} ${error instanceof RenderLimitError ? ZU_UMFANGREICH : UNGEWOEHNLICHE_ZEICHEN}`, { cause: error });
  }
}

const setze = (template: string, data: unknown, date: string, files: RenderJob["files"]): Promise<Uint8Array> =>
  renderer.renderPdf({ workspace: TEMPLATES, main: join(TEMPLATES, template), data, files }, date);

/**
 * Eine Vorlage aus templates/ als PDF/A-3b; label steht vorn in der Meldung, files liegen nur für diesen Lauf neben der Vorlage.
 * Fehlt eine Glyphe, nennt der Fehler das Zeichen und wo es in data steht (ZeichenFehler)
 */
export async function setzeVorlage(template: string, data: unknown, date: string, label: string, files: RenderJob["files"] = []): Promise<Uint8Array> {
  try {
    return await mitMeldung(label, () => setze(template, data, date, files));
  } catch (error) {
    throw zeichenFehler(error, data) ?? error;
  }
}

/** Ob Typst eine Vorlage zur Probe setzt. Endete der Prozess, etwa aus Speichermangel, sagt das nichts über den Inhalt */
async function setztProbe(label: string, setzen: () => Promise<unknown>, meldung: (ursache: string) => string): Promise<boolean> {
  try {
    await setzen();
    return true;
  } catch (error) {
    if (!(error instanceof RenderProcessError)) return false;
    warne(label, error);
    throw new RenderProcessError(meldung(error.message), { cause: error });
  }
}

/** Ob Typst das Bild in ein PDF/A einbetten kann; CMYK und beschädigte Dateien scheitern erst dabei und verhinderten sonst jedes spätere PDF */
export function embedsInPdf({ data, format }: Logo): Promise<boolean> {
  const file = `bildprobe.${format}`;
  return setztProbe(
    "Die Bildprobe",
    () => setze("bildprobe.typ", { file }, "2026-01-01", [{ name: file, base64: Buffer.from(data).toString("base64") }]),
    (ursache) => `Das Bild ließ sich nicht prüfen: ${ursache} Bitte noch einmal versuchen oder ein kleineres Bild nehmen.`,
  );
}

/**
 * Ob Typst dieses eine Zeichen setzt, wenn nötig aus einer anderen Schrift; eine fehlende Glyphe fällt ihm erst beim Schreiben
 * des PDF/A auf. Nur für einzelne Zeichen: Fremden Text setzt erst der Beleg, nicht schon eine Prüfung davor.
 */
export function characterInPdf(character: string): Promise<boolean> {
  return setztProbe(
    "Die Zeichenprobe",
    () => setze("zeichenprobe.typ", { character }, "2026-01-01", []),
    (ursache) => `Ob Haben alle Zeichen drucken kann, ließ sich nicht prüfen: ${ursache} Bitte noch einmal versuchen.`,
  );
}
