import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Cents } from "@haben/core";

vi.mock("../server/functions/company.ts", () => ({ savePlanTemplateSettings: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
  useRouter: () => ({ invalidate: vi.fn() }),
}));
// Die übrigen Felder der Karte laden Server-Funktionen; die Felder der Währung brauchen sie nicht
vi.mock("./InvoiceEditorFields.tsx", () => ({ InvoiceCustomerFields: () => null, InvoiceDatePaymentFields: () => null, InvoiceTaxFields: () => null }));
const { PlanTemplatesCard } = await import("./PlanTemplatesCard.tsx");
const { PaymentPlanFields, toPlanRows } = await import("./PaymentPlanFields.tsx");
const { PaymentTermField } = await import("./PaymentMethodFields.tsx");
const { SkontoFields } = await import("./SkontoFields.tsx");
const { CashInvoiceFields } = await import("./CashInvoiceFields.tsx");
const { InvoiceCurrencyFields } = await import("./InvoiceEditorDetails.tsx");

/*
 * Ein Feld mit aria-invalid trägt den Rahmen in --danger-ink (styles.css, #2917); rot ohne Text am Feld hieße, den Fehler
 * nur über die Farbe zu zeigen (WCAG 1.4.1, F81). Bauteile, die während des Tippens selbst prüfen, setzen aria-invalid
 * deshalb nur, wenn eine Meldung oder die Regel als Text am Feld steht (DESIGN.md, Felder).
 */
const ungueltig = 'aria-invalid="true"';

describe("Feld mit Fehler nur mit Text am Feld (#2917)", () => {
  it("neue Zahlungsplan-Vorlage ohne Namen: nicht ungültig, eine Meldung gibt es dort nicht", () => {
    const html = renderToStaticMarkup(createElement(PlanTemplatesCard, { templates: [{ name: "", rows: [] }] }));
    expect(html).toContain("Name der Vorlage");
    expect(html).not.toContain(ungueltig);
  });

  it("Zahlungsplan mit leerer Bezeichnung: nicht ungültig, die Bezeichnung darf leer sein", () => {
    const rows = toPlanRows([
      { label: "", share: { kind: "prozent", value: 3000 }, due: "Auftrag" },
      { label: "Schlussrechnung", share: { kind: "rest" }, due: "Abnahme" },
    ]);
    const html = renderToStaticMarkup(createElement(PaymentPlanFields, { id: "plan", rows, onChange: () => {} }));
    expect(html).not.toContain(ungueltig);
  });

  it("Zahlungsziel außerhalb von 0 bis 120 vor dem Speichern: ungültig mit der Regel als Hinweis, auch ohne Rechnungsdatum", () => {
    for (const dueDate of ["", null]) {
      const html = renderToStaticMarkup(createElement(PaymentTermField, { value: "200", dueDate, valid: false, error: undefined, onChange: () => {} }));
      expect(html, `Fälligkeit ${JSON.stringify(dueDate)}`).toContain(ungueltig);
      expect(html, `Fälligkeit ${JSON.stringify(dueDate)}`).toContain(">Ganze Tage von 0 bis 120.</span>");
    }
    // Ohne Rechnungsdatum und mit gültigem Ziel bleibt der Strich
    const ohneDatum = renderToStaticMarkup(createElement(PaymentTermField, { value: "14", dueDate: null, valid: true, error: undefined, onChange: () => {} }));
    expect(ohneDatum).toContain(">–</span>");
    expect(ohneDatum).not.toContain(ungueltig);
  });

  it("Skonto: eine unvollständige Stufe ist erst mit der Meldung darunter ungültig", () => {
    const rows = [{ key: "1", percent: "zwei", days: "10" }];
    const ohne = renderToStaticMarkup(createElement(SkontoFields, { id: "skonto", rows, onChange: () => {} }));
    expect(ohne).not.toContain(ungueltig);
    const meldung = "Je Stufe einen Satz (z. B. 2) und eine Frist in Tagen angeben.";
    const mit = renderToStaticMarkup(createElement(SkontoFields, { id: "skonto", rows, onChange: () => {}, problem: meldung }));
    expect(mit).toMatch(/<input[^>]*aria-invalid="true"[^>]*value="zwei"/);
    expect(mit).not.toMatch(/<input[^>]*aria-invalid="true"[^>]*value="10"/);
    expect(mit).toContain(meldung);
  });

  it("bar kassieren mit 0,00: nicht ungültig, das Formular meldet den Betrag beim Absenden", () => {
    const offen: Cents = 0;
    const rechnung = { id: "r1", number: "RE-2026-001", date: "2026-11-02", customer: "Muster GmbH", open: offen, skonto: [], offeneKorrektur: false };
    const html = renderToStaticMarkup(createElement(CashInvoiceFields, { invoices: [rechnung], date: "2026-11-14", kleinunternehmer: false }));
    expect(html).toContain('value="0,00"');
    expect(html).not.toContain(ungueltig);
  });

  it("Währung und Kurs, die sich nicht lesen lassen: nicht ungültig, eine Meldung gibt es dort nicht", () => {
    const editor = {
      currency: "US",
      currencyCode: "US",
      exchangeRate: "abc",
      exchangeRateDate: "",
      foreign: true,
      rateInfo: null,
      setCurrency: () => {},
      setExchangeRate: () => {},
      setExchangeRateDate: () => {},
      tageskurs: false,
      touch: (set: unknown) => set,
    };
    const html = renderToStaticMarkup(createElement(InvoiceCurrencyFields, { editor: editor as never }));
    expect(html).toContain('name="exchangeRate"');
    expect(html).not.toContain(ungueltig);
  });
});
