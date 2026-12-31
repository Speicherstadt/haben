import { withReplacements } from "./printable-text.ts";
import type { InvoiceDocument } from "./types.ts";

/*
 * Storno und Korrektur tragen Texte des festgeschriebenen Originals weiter, die niemand mehr ändern kann (#4418). Kam es aus
 * einem Fremdsystem, kann ein Zeichen dabei sein, das Typst nicht setzt; ohne Ersatz ließe es sich nie stornieren. Haben setzt
 * deshalb erst den genauen Text und nur, wenn das an einer Glyphe scheitert, mit Ersatzzeichen (withCustomLayout in
 * apps/web): So bleibt stehen, was die Schrift eines eigenen Layouts druckt. Das XML nennt Nummer (BT-25) und Käufer (BT-44)
 * immer genau.
 */

/** Meldung von Typst beim Schreiben des PDF/A, wenn keine Schrift ein Zeichen setzt */
export const glypheFehlt = (error: unknown): boolean => error instanceof Error && error.message.includes("could not be displayed");

/** Alle Texte eines Werts, auch in Listen und Objekten */
function ersetzt<T>(wert: T): T {
  if (typeof wert === "string") return withReplacements(wert) as T;
  if (Array.isArray(wert)) return wert.map(ersetzt) as T;
  if (wert === null || typeof wert !== "object") return wert;
  return Object.fromEntries(Object.entries(wert).map(([name, inhalt]) => [name, ersetzt(inhalt)])) as T;
}

/** Was der Beleg vom Original hat: das Storno alles, die Korrektur den Käufer, jeder dessen Nummer; den Rest ändert man im Entwurf */
function vomOriginal({ kind, corrects, buyer, lines, references, deliveryAddress, exemptionReason }: InvoiceDocument) {
  if (kind === "storno") return { corrects, buyer, lines, references, deliveryAddress, exemptionReason };
  return kind === "korrektur" ? { corrects, buyer } : { corrects };
}

export function mitErsatzzeichen(doc: InvoiceDocument): InvoiceDocument {
  if (!doc.ersatzzeichen || !doc.corrects) return doc;
  const vorhanden = Object.fromEntries(Object.entries(vomOriginal(doc)).filter(([, wert]) => wert !== undefined));
  return { ...doc, ...ersetzt(vorhanden) };
}
