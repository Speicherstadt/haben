import { withReplacements } from "./printable-text.ts";
import type { Buyer, InvoiceDocument, InvoiceKind, Letterhead, Seller } from "./types.ts";

/*
 * Belege tragen Texte festgeschriebener Rechnungen weiter, die niemand mehr ändern kann (#4418): Storno und Korrektur die des
 * Originals, Mahnung, Übersicht offener Rechnungen, Ratenzahlung und Lieferschein vor allem deren Nummer. Kam die Rechnung aus
 * einem Fremdsystem, kann ein Zeichen dabei sein, das Typst nicht setzt; ohne Ersatz entstünde der Beleg nie. Haben setzt deshalb erst
 * den genauen Text und nur, wenn das an einer Glyphe scheitert, mit Ersatzzeichen (mitErsatzversuch in apps/web): So bleibt
 * stehen, was die Schrift eines eigenen Layouts druckt. Das XML nennt Nummer (BT-25) und Käufer (BT-44) immer genau.
 */

/** Meldung von Typst beim Schreiben des PDF/A, wenn keine Schrift ein Zeichen setzt */
export const glypheFehlt = (error: unknown): boolean => error instanceof Error && error.message.includes("could not be displayed");

/**
 * Alle Texte eines Werts, auch in Listen und Objekten. Der heutige Firmenname bleibt: Er lässt sich ändern, und als
 * Kontoinhaber gälte er sonst als ein anderer (accountHolder).
 */
function ersetzt<T>(wert: T, firma: string): T {
  if (typeof wert === "string") return (wert === firma ? wert : withReplacements(wert)) as T;
  if (Array.isArray(wert)) return wert.map((inhalt) => ersetzt(inhalt, firma)) as T;
  if (wert === null || typeof wert !== "object") return wert;
  return Object.fromEntries(Object.entries(wert).map(([name, inhalt]) => [name, ersetzt(inhalt, firma)])) as T;
}

function ersetztIn<T extends object>(wert: T, felder: readonly (keyof T)[], firma: string): T {
  const vorhanden = felder.filter((feld) => wert[feld] !== undefined);
  return { ...wert, ...Object.fromEntries(vorhanden.map((feld) => [feld, ersetzt(wert[feld], firma)])) };
}

type Beleg = Letterhead & { seller: Seller };

/** Der Beleg mit Ersatzzeichen in den Feldern, die niemand mehr ändern kann; nur im zweiten Versuch */
export const festesErsetzt = <T extends Beleg>(doc: T, felder: readonly (keyof T)[]): T => (doc.ersatzzeichen ? ersetztIn(doc, felder, doc.seller.name) : doc);

/**
 * Wie festesErsetzt für einen Brief zu einer Rechnung (Mahnung, Ratenzahlung, Lieferschein). Aus ihr stammen auch das Konto und vom
 * Kunden Nummer und Ansprechpartner. Namen und Anschriften sind die von heute (withCurrentSeller, withCurrentBuyer); am
 * Sammelkontakt ist es der Empfänger der Rechnung, den mahnanschrift in apps/web vorher auf druckbare Zeichen prüft.
 */
export function briefMitErsatzzeichen<T extends Beleg & { buyer: Buyer }>(doc: T, felder: readonly (keyof T)[]): T {
  if (!doc.ersatzzeichen) return doc;
  const firma = doc.seller.name;
  return {
    ...ersetztIn(doc, felder, firma),
    seller: ersetztIn(doc.seller, ["kontoinhaber", "bank"], firma),
    buyer: ersetztIn(doc.buyer, ["kundennummer", "ansprechpartner"], firma),
  };
}

/** Was der Beleg vom Original hat: das Storno alles, die Korrektur den Käufer, jeder dessen Nummer; den Rest ändert man im Entwurf */
const VOM_ORIGINAL: Record<InvoiceKind, readonly (keyof InvoiceDocument)[]> = {
  rechnung: ["corrects"],
  korrektur: ["corrects", "buyer"],
  storno: ["corrects", "buyer", "lines", "references", "deliveryAddress", "exemptionReason"],
};

export const mitErsatzzeichen = (doc: InvoiceDocument): InvoiceDocument => (doc.corrects ? festesErsetzt(doc, VOM_ORIGINAL[doc.kind]) : doc);
