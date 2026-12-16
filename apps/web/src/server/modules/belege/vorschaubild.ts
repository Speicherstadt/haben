import type { PdfReader, PdfSource } from "@speicherstadt/pdf";

declare const Bun: {
  Image: new (
    bytes: Uint8Array,
  ) => {
    resize(width: number, height: number, options: { fit: "fill" }): { png(): { bytes(): Promise<Uint8Array> } };
  };
};

/*
 * Vorschaubild der ersten Seite für Beleg- und Rechnungsliste (#2253). Fertige Bilder bleiben im Speicher: Die Schlüssel
 * stehen für unveränderliche Dateien (Prüfsumme eines Belegs, festgeschriebene Rechnung).
 */

/** Längere Seite in Pixeln, mehr als die Anzeige in der Liste, für scharfe Bildschirme */
const KANTE = 160;
const HOECHSTENS = 500;
/** Gleichzeitige Umwandlungen: Beim Scrollen fordert die Liste viele Bilder auf einmal an */
const GLEICHZEITIG = 2;

export type Vorschaubild = (schluessel: string, pdf: () => Promise<Uint8Array>) => Promise<Uint8Array>;

/** Der Leser nimmt nur ganze Pixel als Breite. Bei schmalen Belegen kann dadurch die Höhe um mehrere Pixel abweichen. */
export async function ersteSeite(leser: Pick<PdfReader, "info" | "pageImage">, quelle: PdfSource, ende?: AbortSignal): Promise<Uint8Array> {
  ende?.throwIfAborted();
  const [seite] = (await leser.info(quelle)).sizes;
  if (!seite || !(seite.width > 0 && seite.height > 0)) throw new Error("Keine lesbare erste Seite");
  const faktor = KANTE / Math.max(seite.width, seite.height);
  const breite = Math.max(1, Math.round(seite.width * faktor));
  const hoehe = Math.max(1, Math.round(seite.height * faktor));
  ende?.throwIfAborted();
  const bild = await leser.pageImage(quelle, 1, breite);
  if (bild.type === "image/png" && bild.width === breite && bild.height === hoehe) return bild.bytes;
  // Nur das vom Leser erzeugte Bild nachbearbeiten. Die Route liefert auch für Scans immer PNG.
  return new Bun.Image(bild.bytes).resize(breite, hoehe, { fit: "fill" }).png().bytes();
}

export function vorschaubilder(wandeln: (quelle: PdfSource) => Promise<Uint8Array>, hoechstens = HOECHSTENS): Vorschaubild {
  const fertig = new Map<string, Uint8Array>();
  /** Was gerade wartet oder umgewandelt wird; weitere Anfragen derselben Datei warten mit */
  const unterwegs = new Map<string, Promise<Uint8Array>>();
  let laufend = 0;
  const wartende: (() => void)[] = [];

  async function begrenzt<T>(arbeit: () => Promise<T>): Promise<T> {
    // Wer geweckt wird, übernimmt den Platz des Vorgängers; der Zähler bleibt dann gleich
    if (laufend >= GLEICHZEITIG) await new Promise<void>((weiter) => wartende.push(weiter));
    else laufend++;
    try {
      return await arbeit();
    } finally {
      const naechster = wartende.shift();
      if (naechster) naechster();
      else laufend--;
    }
  }

  /** Zuletzt benutzte Einträge stehen hinten; vorn fällt weg, was zu viel ist */
  function merken(schluessel: string, bild: Uint8Array) {
    fertig.delete(schluessel);
    fertig.set(schluessel, bild);
    for (const alt of fertig.keys()) {
      if (fertig.size <= hoechstens) break;
      fertig.delete(alt);
    }
  }

  function umwandeln(schluessel: string, pdf: () => Promise<Uint8Array>) {
    const vorhanden = unterwegs.get(schluessel);
    if (vorhanden) return vorhanden;
    const bild = begrenzt(() => wandeln({ key: schluessel, load: pdf })).finally(() => unterwegs.delete(schluessel));
    unterwegs.set(schluessel, bild);
    return bild;
  }

  /** Wirft, wenn sich das PDF nicht lesen lässt */
  return async (schluessel, pdf) => {
    const bild = fertig.get(schluessel) ?? (await umwandeln(schluessel, pdf));
    merken(schluessel, bild);
    return bild;
  };
}
