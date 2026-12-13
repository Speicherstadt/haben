import type { PdfInfo, SearchHit } from "@speicherstadt/pdf";
import type { PdfViewerLabels } from "@speicherstadt/pdf/viewer";
import type { Box } from "./fundstellen.ts";
import { neuerVersuchHilft, SEITEN_MELDUNG, type SeitenGrund, type Seitengroesse } from "./belegseiten.ts";

/*
 * Was Haben dem Viewer aus @speicherstadt/pdf mitgibt (#2155): die deutschen Wörter, Meldungen statt eines Fehlers und
 * die Lage einer Fundstelle in Punkt. Ohne DOM und React.
 */

/** Die Wörter des Viewers. „Heranzoomen“ statt „Vergrößern“: So heißt über dem Beleg schon der Knopf, der ihn im Blatt öffnet */
export const SEITEN_WOERTER: PdfViewerLabels = {
  toolbar: "Ansicht",
  pages: "Seitenansicht",
  previousPage: "Vorige Seite",
  nextPage: "Nächste Seite",
  pageNumber: "Seite",
  pageCount: (seiten) => `von ${seiten}`,
  zoomOut: "Herauszoomen",
  zoomIn: "Heranzoomen",
  fitWidth: "Auf Breite einpassen",
  zoomValue: (prozent) => `${prozent} %`,
  fitPage: "Ganze Seite",
  rotate: "Drehen",
  search: "Im Beleg suchen",
  previousMatch: "Voriger Treffer",
  nextMatch: "Nächster Treffer",
  matchStatus: (aktuell, alle, mehr) => `${aktuell} von ${alle}${mehr ? "+" : ""}`,
  noMatches: "Keine Treffer",
  searching: "Sucht …",
  // Ohne `download`: Herunterladen steht im Seitenkopf (DESIGN.md, „Gespeichertes PDF“)
  download: "Herunterladen",
  print: "Drucken",
  loading: "Lädt …",
  pageImage: (seite, seiten) => `Seite ${seite} von ${seiten}`,
  pageError: (seite) => `Seite ${seite} lässt sich nicht darstellen.`,
  retry: "Erneut versuchen",
  documentError: SEITEN_MELDUNG.stoerung,
  downloadInstead: "Datei herunterladen",
};

type Grund = SeitenGrund | "bild";

/** Warum der Viewer einen Beleg nicht zeigt; `source.info` lehnt damit ab, `fehlerKarte` liest den Grund */
export const seitenFehler = (grund: Grund): Error & { grund: Grund } => Object.assign(new Error(`Belegvorschau: ${grund}`), { grund });

const grundVon = (fehler: unknown): Grund =>
  fehler instanceof Error && "grund" in fehler && typeof fehler.grund === "string" ? (fehler.grund as Grund) : "stoerung";

/** Die Karte des Viewers statt der Seiten: der Grund und ein neuer Versuch, wo er helfen kann. Den Weg zur Datei setzt die Seitenansicht darunter */
export function fehlerKarte(fehler: unknown): { message: string; retry: boolean } {
  const grund = grundVon(fehler);
  if (grund === "bild") return { message: "Das Bild lässt sich nicht darstellen.", retry: false };
  return { message: SEITEN_MELDUNG[grund], retry: neuerVersuchHilft(grund) };
}

/** Seitenzahl und Größen wie vom Leser des Bausteins */
export const alsInfo = (seiten: number, groessen: readonly Seitengroesse[]): PdfInfo => ({
  pages: seiten,
  sizes: groessen.map((g) => ({ width: g.breite, height: g.hoehe })),
});

/**
 * Ein Bild als eine Seite in Pixeln. Ohne eigene Größe (manches SVG) A4 hoch: Das Bild füllt dann die Breite in diesem
 * Verhältnis, statt als Strich dazustehen.
 */
export const bildInfo = (breite: number, hoehe: number): PdfInfo => ({
  pages: 1,
  sizes: [breite > 0 && hoehe > 0 ? { width: breite, height: hoehe } : { width: 595, height: 842 }],
});

/** Eine Fundstelle (Anteile der Seite) als Marke des Viewers in Punkt, für `show` */
export const fundMarke = (seite: number, box: Box, groesse: Seitengroesse): SearchHit => ({
  page: seite,
  boxes: [{ x: box.x * groesse.breite, y: box.y * groesse.hoehe, width: box.breite * groesse.breite, height: box.hoehe * groesse.hoehe }],
});
