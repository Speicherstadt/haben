import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormMessages } from "./ForeignInvoiceParts.tsx";
import { ForeignInvoiceReferences } from "./ForeignInvoiceReferences.tsx";

// #3293: Ausgangsrechnung hochladen nach DESIGN.md
describe("Teile der Formulare unter „Ausgangsrechnung hochladen“", () => {
  it("zeigt Hinweise und Fehler mit Symbol", () => {
    const html = renderToStaticMarkup(createElement(FormMessages, { warnings: ["Die Datei enthält keine E-Rechnung."], error: "Geht nicht." }));
    expect(html).toMatch(/banner-warn" role="status"><svg/);
    expect(html).toMatch(/banner-danger" role="alert"><svg/);
  });

  it("setzt die Abschnitte als h3 unter die h2 der Karte", () => {
    const html = renderToStaticMarkup(
      createElement(ForeignInvoiceReferences, { value: { buyerOrderReference: "", sellerOrderReference: "", paymentReference: "" }, onChange: () => {} }),
    );
    expect(html).toContain('<h3 id="fremdrechnung-abgleich">Bankabgleich</h3>');
    expect(html).not.toContain("<h2");
  });
});
