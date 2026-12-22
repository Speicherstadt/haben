import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContactTagsField } from "./ContactTagsField.tsx";

/*
 * Ein unverändertes Feld schickt keine Tags mit (#2377): Sonst stellte ein Formular, das vor dem Zusammenführen oder
 * Löschen eines Tags geöffnet wurde, beim Speichern einer Adresse den alten Stand wieder her.
 */
describe("ContactTagsField", () => {
  it("rendert ohne Änderung kein Feld tags, das Speichern lässt die Tags dann unberührt", () => {
    const markup = renderToStaticMarkup(
      createElement(ContactTagsField, { options: [{ id: "1", name: "Alt", uses: 1 }], initial: ["Alt"], onGeaendert: () => {} }),
    );
    expect(markup).toContain("Alt");
    expect(markup).not.toContain('name="tags"');
  });
});
