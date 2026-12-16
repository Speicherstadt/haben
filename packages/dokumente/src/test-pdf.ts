import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFRawStream, PDFRef, PDFString } from "pdf-lib";

/*
 * Für Tests: Wo der Entwurfsvermerk (templates/entwurf.typ) auf jeder Seite eines PDFs steht. Typst setzt ihn mit
 * eigener Deckung (ExtGState /ca 38/255); im Inhaltsstrom zeigt die Stelle des „gs“-Befehls, ob er vor dem Inhalt
 * (Hintergrund, verdeckbar) oder nach ihm (Vordergrund) gezeichnet wird.
 */

const DRAFT_OPACITY = 38 / 255;

export interface DraftLayer {
  /** Die Seite hat den Vermerk */
  marked: boolean;
  /** Der Vermerk wird nach dem ersten Text der Seite gezeichnet, liegt also über dem Inhalt */
  overContent: boolean;
}

export async function draftLayers(pdf: Uint8Array): Promise<DraftLayer[]> {
  const doc = await PDFDocument.load(pdf);
  return doc.getPages().map((page) => {
    const states = page.node.Resources()?.lookupMaybe(PDFName.of("ExtGState"), PDFDict);
    const names = (states?.entries() ?? [])
      .filter(([, ref]) => {
        const opacity = doc.context.lookupMaybe(ref, PDFDict)?.lookupMaybe(PDFName.of("ca"), PDFNumber);
        return opacity !== undefined && Math.abs(opacity.asNumber() - DRAFT_OPACITY) < 0.001;
      })
      .map(([name]) => name.toString());
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => doc.context.lookup(ref)) : [contents];
    const ops = streams.map((s) => Buffer.from(decodePDFRawStream(s as PDFRawStream).decode()).toString("latin1")).join("\n");
    const at = names.map((name) => ops.indexOf(`${name} gs`)).filter((i) => i >= 0);
    const firstText = ops.search(/T[Jj]\b/);
    return { marked: at.length > 0, overContent: at.length > 0 && firstText >= 0 && Math.min(...at) > firstText };
  });
}

/**
 * Was ein Screenreader im Strukturbaum findet (#2399): Überschriften H1 mit ihrem Titel und Bilder mit ihrem Alternativtext;
 * dazu, ob das PDF den Dokumenttitel im Fenster zeigen lässt (#2497)
 */
export interface Lesbar {
  h1: string[];
  /** Alternativtext je Bild (Tag Figure) in Lesereihenfolge, null ohne */
  bilder: (string | null)[];
  /** /DisplayDocTitle true im Katalog */
  fenstertitel: boolean;
}

export async function lesbar(pdf: Uint8Array): Promise<Lesbar> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false });
  const ergebnis: Lesbar = { h1: [], bilder: [], fenstertitel: doc.catalog.getViewerPreferences()?.getDisplayDocTitle() === true };
  const text = (dict: PDFDict, key: string) => {
    const wert = dict.lookup(PDFName.of(key));
    return wert instanceof PDFString || wert instanceof PDFHexString ? wert.decodeText() : null;
  };
  const besuchen = (knoten: unknown): void => {
    const obj = knoten instanceof PDFRef ? doc.context.lookup(knoten) : knoten;
    if (obj instanceof PDFArray) {
      for (const kind of obj.asArray()) besuchen(kind);
      return;
    }
    if (!(obj instanceof PDFDict)) return;
    const tag = obj.lookupMaybe(PDFName.of("S"), PDFName)?.decodeText();
    if (tag === "H1") ergebnis.h1.push(text(obj, "T") ?? "");
    if (tag === "Figure") ergebnis.bilder.push(text(obj, "Alt"));
    besuchen(obj.get(PDFName.of("K")));
  };
  besuchen(doc.catalog.lookupMaybe(PDFName.of("StructTreeRoot"), PDFDict)?.get(PDFName.of("K")));
  return ergebnis;
}
