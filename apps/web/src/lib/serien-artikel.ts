import { type Cents, discountedLineAmount, discountLabel, parseDiscount, parseEuro, type PriceMode } from "@haben/core";
import type { ArticleOption } from "../components/ArticleCombobox.tsx";
import { articleTexts, type LineState, lineWithArticle, sameText } from "./editor-lines.ts";

// Artikel in der Vorlage einer wiederkehrenden Rechnung (#3826): wie in Rechnung und Auftragsbestätigung, nur ohne Positionsrabatt

/** Auch ohne den Betrag je Einheit: Sonst käme der Rabatt mit der nächsten Menge zurück (`updateEditorLine`) */
export const ohneRabatt = (line: LineState): LineState => ({ ...line, discount: "", discountPerUnit: undefined });

export type RabattHinweis = {
  /** „10 %“ oder „5,00 €“ je Einheit, in der Preisart der Vorlage */
  rabatt: string;
  /** Einzelpreis nach Rabatt */
  einzelpreis: Cents;
};

/**
 * Rabatt je Kunde (#2921), den die Vorlage nicht abzieht, solange die Position noch Nummer, Bezeichnung und vollen Preis des
 * Artikels trägt; null = nichts zu sagen. Aus der Position abgeleitet, damit der Hinweis auch nach dem Speichern, nach
 * einem Kundenwechsel und bei einem Rabatt stimmt, der erst später dazukommt.
 */
export function rabattNichtUebernommen(
  line: LineState,
  { articles, contactId, language, mode }: { articles: readonly ArticleOption[]; contactId: string; language: "de" | "en"; mode: PriceMode | null },
): RabattHinweis | null {
  const unitPrice = parseEuro(line.unitPrice);
  if (!unitPrice) return null;
  for (const article of articles) {
    if (article.number !== line.itemNumber || !article.discounts?.some((d) => d.contactId === contactId)) continue;
    if (!sameText(articleTexts(article, language).description, line.description)) continue;
    // Menge 1: der Rabatt je Einheit
    const eine = lineWithArticle({ ...line, quantity: "1" }, article, contactId, language, mode, null);
    const discount = parseDiscount(eine.discount);
    if (parseEuro(eine.unitPrice) !== unitPrice || !discount || discount === "ungültig") continue;
    return { rabatt: discountLabel(discount), einzelpreis: discountedLineAmount({ quantity: 1000, unitPrice, discount }) };
  }
  return null;
}
