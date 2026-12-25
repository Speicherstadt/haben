import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyLine, parseLine } from "../lib/editor-lines.ts";
import type { InvoiceEditorFigures } from "./use-invoice-editor-figures.ts";

const { saveArticle } = vi.hoisted(() => ({ saveArticle: vi.fn() }));
vi.mock("../server/functions/articles.ts", () => ({ saveArticle }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));

import { useInvoiceEditorArticles } from "./use-invoice-editor-articles.ts";

/* Eine Position wird zum Artikel und nimmt ihren Arbeitsanteil nach § 35a EStG mit (#3620) */

const setNewArticle = vi.fn();
const editor = {
  grossPrices: false,
  showsVat: true,
  priceMode: "netto",
  fixedRate: null,
  run: (action: () => Promise<void>) => action(),
  reload: async () => undefined,
  setNewArticle,
  articles: [],
} as unknown as InvoiceEditorFigures;
const position = { ...emptyLine("Stk.", 1900), description: "Rauchwarnmelder mit Montage", unitPrice: "40,00", arbeitskosten: true };

describe("Artikel aus einer Position (#3620)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("„Als Artikel speichern“ übernimmt den Arbeitsanteil", () => {
    useInvoiceEditorArticles(editor).storeAsArticle(parseLine({ ...position, arbeitsanteil: "24,00" }));
    const anteil = { arbeitskosten: true, arbeitsanteil: { kind: "betrag", value: 2400 } };
    expect(saveArticle).toHaveBeenCalledExactlyOnceWith({ data: { id: null, article: expect.objectContaining(anteil) } });
  });

  it("„Neuer Artikel“ füllt den Anteil wie eingegeben vor, auch einen noch leeren", () => {
    const { openNewArticle } = useInvoiceEditorArticles(editor);
    for (const arbeitsanteil of ["24,00", ""]) {
      openNewArticle({ ...position, arbeitsanteil }, "Rauchwarnmelder");
      expect(setNewArticle).toHaveBeenLastCalledWith(expect.objectContaining({ prefill: expect.objectContaining({ arbeitskosten: true, arbeitsanteil }) }));
    }
  });
});
