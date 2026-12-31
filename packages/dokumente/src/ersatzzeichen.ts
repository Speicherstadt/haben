import { withReplacements } from "./printable-text.ts";
import type { Buyer, InvoiceDocument, InvoiceKind, Letterhead } from "./types.ts";

/*
 * Belege tragen Texte festgeschriebener Rechnungen weiter, die niemand mehr ändern kann (#4418): Storno und Korrektur die des
 * Originals, Mahnung, Übersicht offener Rechnungen, Ratenzahlung und Lieferschein deren Nummer. Kam die Rechnung aus einem
 * Fremdsystem, kann ein Zeichen dabei sein, das Typst nicht setzt; ohne Ersatz entstünde der Beleg nie. Haben setzt deshalb erst
 * den genauen Text und nur, wenn das an einer Glyphe scheitert, mit Ersatzzeichen (mitErsatzversuch in apps/web): So bleibt
 * stehen, was die Schrift eines eigenen Layouts druckt. Das XML nennt Nummer (BT-25) und Käufer (BT-44) immer genau.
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

function ersetztIn<T extends object>(wert: T, felder: readonly (keyof T)[]): T {
  const vorhanden = felder.filter((feld) => wert[feld] !== undefined);
  return { ...wert, ...Object.fromEntries(vorhanden.map((feld) => [feld, ersetzt(wert[feld])])) };
}

/** Der Beleg mit Ersatzzeichen in den Feldern, die niemand mehr ändern kann; nur im zweiten Versuch */
export const festesErsetzt = <T extends Letterhead>(doc: T, felder: readonly (keyof T)[]): T => (doc.ersatzzeichen ? ersetztIn(doc, felder) : doc);

/**
 * Wie festesErsetzt für einen Brief zu einer Rechnung (Mahnung, Ratenzahlung, Lieferschein). Vom Kunden stammen nur Kundennummer und
 * Ansprechpartner aus der Rechnung; Name und Anschrift stehen am Kontakt und lassen sich dort ändern (withCurrentBuyer).
 */
export function briefMitErsatzzeichen<T extends Letterhead & { buyer: Buyer }>(doc: T, felder: readonly (keyof T)[]): T {
  const buyer = doc.ersatzzeichen ? ersetztIn(doc.buyer, ["kundennummer", "ansprechpartner"]) : doc.buyer;
  return { ...festesErsetzt(doc, felder), buyer };
}

/** Was der Beleg vom Original hat: das Storno alles, die Korrektur den Käufer, jeder dessen Nummer; den Rest ändert man im Entwurf */
const VOM_ORIGINAL: Record<InvoiceKind, readonly (keyof InvoiceDocument)[]> = {
  rechnung: ["corrects"],
  korrektur: ["corrects", "buyer"],
  storno: ["corrects", "buyer", "lines", "references", "deliveryAddress", "exemptionReason"],
};

export const mitErsatzzeichen = (doc: InvoiceDocument): InvoiceDocument => (doc.corrects ? festesErsetzt(doc, VOM_ORIGINAL[doc.kind]) : doc);
