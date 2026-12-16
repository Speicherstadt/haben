import { pdfToPageImages, type PdfToImages } from "./pdf-pages.ts";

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

export function vorschaubilder(wandeln: PdfToImages = pdfToPageImages, hoechstens = HOECHSTENS): Vorschaubild {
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
    let bild = unterwegs.get(schluessel);
    if (!bild) {
      bild = begrenzt(async () => (await wandeln(await pdf(), 1, KANTE)).pages[0]!).finally(() => unterwegs.delete(schluessel));
      unterwegs.set(schluessel, bild);
    }
    return bild;
  }

  /** Wirft, wenn sich das PDF nicht lesen lässt oder pdftoppm fehlt */
  return async (schluessel, pdf) => {
    const bild = fertig.get(schluessel) ?? (await umwandeln(schluessel, pdf));
    merken(schluessel, bild);
    return bild;
  };
}

export const vorschaubild = vorschaubilder();
