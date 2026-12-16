import type { PageSize, PdfReader, PdfSource } from "@speicherstadt/pdf";

declare const Bun: {
  Image: new (
    bytes: Uint8Array,
  ) => {
    resize(width: number, height: number, options: { fit: "fill" }): { png(): { bytes(): Promise<Uint8Array> } };
  };
};

type Leser = Pick<PdfReader, "info" | "pageImage">;

/** Listen und KI-Auslesung teilen sich die Größenberechnung. Der Leser kennt die Seitenzahl schon vor dem Rendern. */
export async function seitenAlsPng(leser: Leser, quelle: PdfSource, limit: number, kante: number, ende?: AbortSignal) {
  ende?.throwIfAborted();
  const { pages, sizes } = await leser.info(quelle);
  const anzahl = Math.min(pages, limit);
  if (!anzahl || anzahl > sizes.length) throw new Error("Keine lesbaren Seitenangaben");
  const bilder: Uint8Array[] = [];
  // Nacheinander, damit ein langer Beleg den Leser nicht mit Aufträgen für alle Seiten belegt.
  for (const [index, seite] of sizes.slice(0, anzahl).entries()) {
    ende?.throwIfAborted();
    bilder.push(await seitenbild(leser, quelle, index + 1, seite, kante));
  }
  return { pages: bilder, truncated: pages > limit };
}

/** Der Leser nimmt nur ganze Pixel als Breite. Bei schmalen Belegen kann dadurch die Höhe um mehrere Pixel abweichen. */
async function seitenbild(leser: Leser, quelle: PdfSource, nummer: number, seite: PageSize, kante: number): Promise<Uint8Array> {
  if (!(seite.width > 0 && seite.height > 0)) throw new Error("Ungültige Seitengröße");
  const faktor = kante / Math.max(seite.width, seite.height);
  const breite = Math.max(1, Math.round(seite.width * faktor));
  const hoehe = Math.max(1, Math.round(seite.height * faktor));
  const bild = await leser.pageImage(quelle, nummer, breite);
  if (bild.type === "image/png" && bild.width === breite && bild.height === hoehe) return bild.bytes;
  // Nur das vom Leser erzeugte Bild nachbearbeiten. Haben liefert auch für Scans immer PNG.
  return new Bun.Image(bild.bytes).resize(breite, hoehe, { fit: "fill" }).png().bytes();
}
