import type { LayoutAngabe, LayoutDocumentType } from "@haben/core";
import { kenntPflichtangabenFelder, type Letterhead, type PdfRequest, ZeichenFehler, zeichenFehler } from "@haben/dokumente";
import { eq } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { mitBriefpapier } from "./briefpapier.ts";
import { rendererFor } from "./layout-pakete.ts";
import { LayoutError, typstMeldung } from "./layout-pruefung.ts";
import { customLayoutJob, dataForVersion } from "./layout-renderer.ts";
import { testStubPdf } from "./layout-test-pdf.ts";
import { loadDesign } from "./letterhead.ts";
import { fontsForRender } from "./schriften.ts";

/* Belege mit dem zugeordneten Layout setzen (#113): Briefkopf mit Layout und Optionen, eigene Layouts über den Render-Prozess */

export class LayoutRenderError extends LayoutError {}

/** Das eigene Layout, das im Markenprofil für die Belegart gilt; null = eingebaut */
export async function customLayoutFor(type: LayoutDocumentType, profil?: string | null, q: Db | Tx = db) {
  const ref = (await loadDesign(q, profil)).layouts[type];
  if (ref.kind !== "eigen") return null;
  const [row] = await q.select().from(schema.belegLayouts).where(eq(schema.belegLayouts.id, ref.id));
  if (!row) throw new LayoutRenderError("Das zugeordnete Layout gibt es nicht mehr. Bitte unter Einstellungen › Beleggestaltung ein anderes wählen.");
  return row;
}

/**
 * Briefkopf mit dem eingebauten Layout der Belegart und seinen Optionen (layout-katalog.ts in packages/core); bei einem
 * eigenen Layout unverändert. Die Vorlage, Vorgaben für Schrift und Farbe und die Stelle des Logos folgen daraus.
 */
export async function mitEingebautemLayout(
  type: LayoutDocumentType,
  letterhead: Letterhead,
  /** Ungespeicherte Wahl aus der Vorschau, vor der gespeicherten */
  entwurf?: Record<string, Record<string, string>>,
  q: Db | Tx = db,
): Promise<Letterhead> {
  const design = await loadDesign(q, letterhead.profil);
  const ref = design.layouts[type];
  if (ref.kind !== "eingebaut") return letterhead;
  return { ...letterhead, layout: { id: ref.id, optionen: entwurf?.[ref.id] ?? design.layoutOptions[ref.id] ?? {} } };
}

/**
 * Briefkopf für ein eigenes Layout, das sich selbst beschreibt (#1472), mit seinen gewählten Optionen; ohne Angabe
 * unverändert. optionen ist eine ungespeicherte Wahl, vor der gespeicherten.
 */
export async function mitEigenemLayout(
  layout: { id: string; selfDescription: LayoutAngabe | null },
  letterhead: Letterhead,
  optionen?: Record<string, string>,
  q: Db | Tx = db,
): Promise<Letterhead> {
  const { id, selfDescription: angabe } = layout;
  if (!angabe) return letterhead;
  return { ...letterhead, eigenesLayout: { angabe, optionen: optionen ?? (await loadDesign(q, letterhead.profil)).layoutOptions[id] ?? {} } };
}

/**
 * Fängt über pdfFrom die fertigen Daten der Vorlage ab und bricht build ab, bevor eine Vorlage gesetzt oder das XML
 * erzeugt ist (#609). Ohne Aufruf von pdfFrom setzt build keine Belegvorlage; dann gilt sein Ergebnis.
 */
async function datenAbfangen<T>(letterhead: Letterhead, build: (letterhead: Letterhead) => T) {
  const abgefangen: PdfRequest[] = [];
  const abbruch = new Error("Daten für das eigene Layout abgefangen");
  const pdfFrom = (request: PdfRequest) => {
    abgefangen.push(request);
    throw abbruch;
  };
  try {
    return { ergebnis: await build({ ...letterhead, pdfFrom }) };
  } catch (error) {
    const [request] = abgefangen;
    if (error !== abbruch || !request) throw error;
    return { request };
  }
}

/** Setzt die abgefangenen Daten mit dem eigenen Layout im Render-Prozess */
async function eigenesPdf(layout: typeof schema.belegLayouts.$inferSelect, letterhead: Letterhead, request: PdfRequest, q: Db | Tx): Promise<Uint8Array> {
  const { data, date, bilder } = request;
  try {
    const renderer = await rendererFor(layout);
    const briefkopf = { ...letterhead, ...(bilder ? { bilder } : {}) };
    return await renderer.renderPdf(await customLayoutJob(layout, dataForVersion(layout.schemaVersion, data), briefkopf, await fontsForRender(q)), date);
  } catch (error) {
    const meldung = `Das Layout „${layout.name}“ ließ sich nicht setzen: ${typstMeldung(error)}. Bitte unter Einstellungen › Beleggestaltung ein anderes wählen.`;
    throw zeichenFehler(error, data) ?? new LayoutRenderError(meldung);
  }
}

/**
 * Setzt einen Beleg und versucht es einmal mit Ersatzzeichen, wenn eine Glyphe fehlt: Sie stehen nur für Texte, die niemand
 * mehr ändern kann (#4418, ersatzzeichen.ts in packages/dokumente). Fehlt danach noch eine, nennt der Fehler die: Dieser Text
 * lässt sich ändern (#4573). Sonst bleibt es beim ersten Fehler.
 */
export async function mitErsatzversuch<Doc extends Letterhead, T>(doc: Doc, build: (doc: Doc) => T): Promise<Awaited<T>> {
  try {
    return await build(doc);
  } catch (error) {
    if (!(error instanceof ZeichenFehler)) throw error;
    try {
      return await build({ ...doc, ersatzzeichen: true });
    } catch (zweiter) {
      throw zweiter instanceof ZeichenFehler ? zweiter : error;
    }
  }
}

/** Setzt einen Beleg mit dem Layout der Belegart (setze), wenn nötig mit Ersatzzeichen (mitErsatzversuch) */
export async function withCustomLayout<T>(type: LayoutDocumentType, letterhead: Letterhead, build: (letterhead: Letterhead) => T, q: Db | Tx = db): Promise<T> {
  return mitErsatzversuch(letterhead, (briefkopf) => setze(type, briefkopf, build, q));
}

/**
 * Erzeugt ein PDF mit dem Layout der Belegart. build ist der Aufruf aus @haben/dokumente (etwa buildEInvoice); bei einem
 * eigenen Layout ruft setze es zweimal: Der erste Aufruf liefert die Daten (datenAbfangen), der zweite bekommt das PDF aus
 * dem Render-Prozess.
 */
async function setze<T>(type: LayoutDocumentType, letterhead: Letterhead, build: (letterhead: Letterhead) => T, q: Db | Tx): Promise<Awaited<T>> {
  const layout = await customLayoutFor(type, letterhead.profil, q);
  if (!layout) {
    const mitLayout = await mitEingebautemLayout(type, letterhead, undefined, q);
    const stub = testStubPdf();
    return mitBriefpapier(await build(stub && !mitLayout.pdfFrom ? { ...mitLayout, pdfFrom: () => stub } : mitLayout), mitLayout);
  }
  // Kennt das Layout die Stelle der Pflichtangaben nicht, bekommt es sie nur über legal (#1651)
  const eigener = { ...(await mitEigenemLayout(layout, letterhead, undefined, q)), legalFieldOnly: !kenntPflichtangabenFelder(layout.source) };
  const erster = await datenAbfangen(eigener, build);
  if (!erster.request) return erster.ergebnis;
  const pdf = await eigenesPdf(layout, eigener, erster.request, q);
  return mitBriefpapier(await build({ ...eigener, pdfFrom: () => pdf }), eigener);
}
