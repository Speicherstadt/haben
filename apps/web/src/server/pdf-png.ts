import { PdfError, type PageSize, type PdfReader, type PdfSource } from "@speicherstadt/pdf";
import { MAX_PDF_PIXEL } from "./pdf-leser.ts";

declare const Bun: {
  Image: new (
    bytes: Uint8Array,
  ) => {
    resize(width: number, height: number, options: { fit: "fill" }): { png(): { bytes(): Promise<Uint8Array> } };
  };
};

type Leser = Pick<PdfReader, "info" | "pageImage">;

/** Listen und KI geben die lange Kante in Pixeln vor, Briefpapier die Auflösung in Punkten pro Zoll. */
type Groesse = number | { dpi: number };

export async function seitenAlsPng(leser: Leser, quelle: PdfSource, limit: number, groesse: Groesse, ende?: AbortSignal) {
  ende?.throwIfAborted();
  const { pages, sizes } = await leser.info(quelle);
  const anzahl = Math.min(pages, limit);
  if (!anzahl || anzahl > sizes.length) throw new Error("Keine lesbaren Seitenangaben");
  const bilder: Uint8Array[] = [];
  // Nacheinander, damit ein langer Beleg den Leser nicht mit Aufträgen für alle Seiten belegt.
  for (const [index, seite] of sizes.slice(0, anzahl).entries()) {
    ende?.throwIfAborted();
    bilder.push(await seitenbild(leser, quelle, index + 1, seite, groesse));
  }
  return { pages: bilder, truncated: pages > limit };
}

/** Der Leser nimmt nur ganze Pixel als Breite. Bei schmalen Belegen kann dadurch die Höhe um mehrere Pixel abweichen. */
async function seitenbild(leser: Leser, quelle: PdfSource, nummer: number, seite: PageSize, groesse: Groesse): Promise<Uint8Array> {
  if (!(seite.width > 0 && seite.height > 0)) throw new Error("Ungültige Seitengröße");
  const faktor = typeof groesse === "number" ? groesse / Math.max(seite.width, seite.height) : groesse.dpi / 72;
  const breite = Math.max(1, Math.round(seite.width * faktor));
  const hoehe = Math.max(1, Math.round(seite.height * faktor));
  if (breite * hoehe > MAX_PDF_PIXEL) throw new PdfError("too-large");
  const bild = await leser.pageImage(quelle, nummer, breite);
  if (bild.type === "image/png" && bild.width === breite && bild.height === hoehe) return bild.bytes;
  // Nur das vom Leser erzeugte Bild nachbearbeiten. Haben liefert auch für Scans immer PNG.
  return new Bun.Image(bild.bytes).resize(breite, hoehe, { fit: "fill" }).png().bytes();
}
