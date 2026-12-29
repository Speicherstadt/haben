/** Nachrichten zwischen App und Render-Prozess (render-client.ts, render-worker.ts) */

export interface RenderJob {
  /** Projektwurzel; Typst liest nur Dateien darunter */
  workspace: string;
  /** Hauptdatei, absolut und unter workspace */
  main: string;
  /** Kommt als sys.inputs.data an */
  data: unknown;
  /** Logo und Briefpapier: liegen nur für diesen Lauf als Dateien neben der Vorlage */
  files: { name: string; base64: string }[];
  /** Statt des SVG ein PDF/A-3b mit diesem Datum als Erstellungszeit (ISO-Datum) */
  pdf?: { date: string };
  /** Label, dessen Elemente das Blatt mitliefert (found), etwa die Angabe eines Layouts über sich selbst (#1472); nur ohne pdf */
  query?: string;
  /** Eigene Schriften neben den mitgelieferten (#1376); sha256 kennzeichnet die Datei */
  fonts?: RenderFont[];
}

export interface RenderFont {
  sha256: string;
  base64: string;
}

export interface RenderedSheet {
  /** Alle Seiten untereinander in einem SVG */
  svg: string;
  pages: number;
  /** Maße einer Seite in Punkt */
  width: number;
  height: number;
  /** Kompilieren und SVG, ohne Warten in der Schlange */
  ms: number;
  /** Schriftfamilien, die die Vorlage nennt, die Typst aber nicht kennt, in Kleinbuchstaben wie von Typst gemeldet */
  missingFonts: string[];
  /** Elemente mit dem Label aus query, wie `typst query` sie ausgibt */
  found?: { func?: unknown; value?: unknown }[];
}

/** Eine Schrift, die der Prozess schon hat, kommt nur mit sha256 (render-client.ts merkt sich, was er geschickt hat) */
export type RenderRequest = Omit<RenderJob, "fonts"> & { id: number; fonts: { sha256: string; base64?: string }[] };

export type RenderResponse =
  | { id: number; ok: true; sheet: RenderedSheet }
  | { id: number; ok: true; pdf: string }
  | { id: number; ok: false; message: string };
