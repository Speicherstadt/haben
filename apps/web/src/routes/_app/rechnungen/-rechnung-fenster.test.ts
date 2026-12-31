import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

/* Angaben im Fenster der Rechnungsliste (#2253) */

const leer = vi.hoisted(() => () => null);
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: string }) => createElement("a", null, children) }));
vi.mock("../../../server/functions/invoices.ts", () => ({ getInvoiceDetail: leer }));
vi.mock("../../../components/InvoiceStatus.tsx", () => ({ InvoiceStatus: leer }));
vi.mock("../../../components/RechnungVorschau.tsx", () => ({ RechnungVorschau: leer }));
vi.mock("../../../components/Zahlungen.tsx", () => ({ KeineZahlung: leer, ZahlungZeilen: leer }));
vi.mock("../../../components/DokumentVorschau.tsx", () => ({
  DokumentFenster: ({ children }: { children: unknown }) => children,
  useVorschauDaten: () => ({ daten: { lines: [{ taxRate: 0 }], invoice: { status: "draft" } }, fehler: false }),
}));

const { RechnungFenster } = await import("./-rechnung-fenster.tsx");

function angaben(taxTreatment: string) {
  const rechnung = { id: "r1", number: "RE-1", documentType: null, issueDate: "2026-12-01", gross: 100_000, taxTreatment, customer: "Muster GmbH" };
  const props = { rechnungen: [rechnung], fenster: { offen: "r1" }, rolle: "inhaber" } as unknown as Parameters<typeof RechnungFenster>[0];
  return renderToStaticMarkup(createElement(RechnungFenster, props))
    .replace(/<[^>]+>/g, " ")
    .replace(/[\s\u00a0]+/g, " ");
}

it("nennt ohne Umsatzsteuer nur den Gesamtbetrag, beim Nullsteuersatz Brutto und 0 % (#4498)", () => {
  expect(angaben("regulaer")).toContain("Brutto 1.000,00 € Steuersatz 0 %");
  expect(angaben("kleinunternehmer")).toContain("Gesamtbetrag 1.000,00 €");
  expect(angaben("kleinunternehmer")).not.toMatch(/Steuersatz|%/);
});
