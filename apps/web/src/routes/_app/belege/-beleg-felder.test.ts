import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { useDocumentFields, useDocumentRows } from "./-beleg-felder.ts";
import type { Detail } from "./-beleg-vorschau.tsx";

// „Bezahlt am“ (#3625): vorbelegt mit dem Belegdatum, ein unverändertes oder leeres Feld folgt einem geänderten Belegdatum
const document = { activeElement: null, addEventListener: () => {}, removeEventListener: () => {} };
vi.stubGlobal("document", document);
vi.stubGlobal("window", { event: undefined, document, addEventListener: () => {}, removeEventListener: () => {} });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const container = {
  nodeType: 1,
  nodeName: "DIV",
  tagName: "DIV",
  namespaceURI: "http://www.w3.org/1999/xhtml",
  addEventListener: () => {},
  removeEventListener: () => {},
  ownerDocument: { addEventListener: () => {}, removeEventListener: () => {} },
} as unknown as HTMLElement;

function beleg(overrides: Record<string, unknown> = {}) {
  return {
    supplierName: "Beispiel Cloud Ltd.",
    supplierUstId: "",
    supplierContactId: null,
    invoiceNumber: "A-1",
    documentDate: "2026-12-28",
    dueDate: null,
    serviceFrom: null,
    serviceTo: null,
    payment: "privat",
    paidAt: null,
    asset: null,
    note: "",
    vorsteuerAnteil: null,
    erstattetBezahltes: false,
    averageTaxRateApplies: false,
    reverseCharge: null,
    teilleistungen13b: false,
    currency: "EUR",
    exchangeRate: null,
    exchangeRateSource: null,
    exchangeRateDate: null,
    ...overrides,
  } as unknown as Detail["document"];
}

let felder: ReturnType<typeof useDocumentFields>;
function Probe({ doc }: { doc: Detail["document"] }) {
  felder = useDocumentFields(doc, [], []);
  return null;
}

describe("Belegformular: „Bezahlt am“ vorbelegt und dem Belegdatum folgend (#3625)", () => {
  it("belegt das Feld mit dem Belegdatum vor und zieht es mit einem geänderten Belegdatum mit", async () => {
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe, { doc: beleg() })));
    expect(felder.paidAt).toBe("2026-12-28");
    act(() => felder.setDocumentDate("2027-01-05"));
    expect(felder.paidAt).toBe("2027-01-05");
    await act(async () => root.unmount());
  });

  it("füllt ein leeres Feld, sobald ein Belegdatum kommt", async () => {
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe, { doc: beleg({ documentDate: null }) })));
    expect(felder.paidAt).toBe("");
    act(() => felder.setDocumentDate("2027-01-05"));
    expect(felder.paidAt).toBe("2027-01-05");
    await act(async () => root.unmount());
  });

  it("lässt ein eigenes „Bezahlt am“ stehen, wenn sich das Belegdatum ändert", async () => {
    const root = createRoot(container);
    await act(async () => root.render(createElement(Probe, { doc: beleg({ paidAt: "2027-01-04" }) })));
    expect(felder.paidAt).toBe("2027-01-04");
    act(() => felder.setDocumentDate("2027-01-05"));
    expect(felder.paidAt).toBe("2027-01-04");
    await act(async () => root.unmount());
  });
});

let zeilen: ReturnType<typeof useDocumentRows>;
function ZeilenProbe({ data, aenderbar }: { data: Detail; aenderbar: boolean }) {
  zeilen = useDocumentRows(data, aenderbar);
  return null;
}

describe("Belegformular: überholte Beträge gelten als geändert, „Buchen“ speichert sie zuerst", () => {
  const detail = (tax: number, overrides: Record<string, unknown> = {}, issues: Detail["issues"] = []) =>
    ({
      document: { ...beleg(overrides), statedGross: null, extractedBy: null, abrechnung: null },
      amounts: [{ taxRate: 1900, net: 10_000, tax, vorsteuerAnteil: null, originalNet: null, originalTax: null }],
      positionen: [{ category: "miete", ownAccountId: null, description: "", taxRate: 1900, net: 10_000, tax, originalNet: null }],
      lautBeleg: null,
      issues,
    }) as unknown as Detail;
  const geaendert = async (data: Detail, aenderbar = true) => {
    const root = createRoot(container);
    await act(async () => root.render(createElement(ZeilenProbe, { data, aenderbar })));
    const { dirty } = zeilen;
    await act(async () => root.unmount());
    return dirty;
  };

  it("eine Abrechnung, deren Aufteilung nicht zu den Kostenpositionen passt", async () => {
    const veraltet = detail(1_900, {}, [
      { text: "Die Aufteilung der Differenz passt nicht zu den Kostenpositionen; speichere den Beleg neu", feld: "amounts" },
    ]);
    expect(await geaendert(veraltet)).toBe(true);
    // Während der Auslesung und an einem festgeschriebenen Beleg gibt es nichts zu speichern
    expect(await geaendert(veraltet, false)).toBe(false);
    expect(await geaendert(detail(1_900, {}, [{ text: "Der Betrag weicht vom Saldo ab", feld: "abrechnung" }]))).toBe(false);
  });

  it("ein alter Entwurf nach § 13b mit einer von Hand geänderten Steuer (#331)", async () => {
    expect(await geaendert(detail(1_800, { reverseCharge: "eu_leistung" }))).toBe(true);
    expect(await geaendert(detail(1_900, { reverseCharge: "eu_leistung" }))).toBe(false);
    // Ohne § 13b steht die Steuer so auf dem Beleg
    expect(await geaendert(detail(1_800))).toBe(false);
  });
});
