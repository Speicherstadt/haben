import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { InvoiceDeductsCard } from "./InvoiceDeductsCard.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

it.each([
  [true, "mit Netto und Umsatzsteuer der Abschlagsrechnung"],
  [false, "mit dem Betrag der Abschlagsrechnung"],
])("erklärt den Abzug, Umsatzsteuer ausgewiesen: %s (#4498)", (showsVat, text) => {
  const editor = { contactId: "", customerAbschlaege: [], deducts: [], showsVat, toggleDeduct: () => {} } as unknown as InvoiceEditorModel;
  expect(renderToStaticMarkup(createElement(InvoiceDeductsCard, { editor }))).toContain(text);
});
