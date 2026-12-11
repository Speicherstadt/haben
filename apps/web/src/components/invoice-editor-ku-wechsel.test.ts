import type { KleinunternehmerStand } from "@haben/core";
import { describe, expect, it } from "vitest";
import { editorPayment } from "./invoice-editor-figures.ts";
import type { InvoiceEditorState } from "./use-invoice-editor-state.ts";

/*
 * Review #2851 (Gegenprobe): Der Editor einer Ersatzrechnung ohne eigenen Leistungszeitraum prüft § 19 nach dem Leistungstag
 * des Originals, wie der Server beim Festschreiben (replacementPerformanceDate, Abschn. 19.7 Abs. 1 Satz 1 UStAE).
 * Kleinunternehmer bis 31.12.2025, Regelbesteuerung ab 01.01.2026; Original über eine Leistung vom 15.12.2025.
 */
const stand: KleinunternehmerStand = {
  aenderungen: [
    { date: "2025-03-01", value: true },
    { date: "2026-01-01", value: false, ab: true },
  ],
  aktuell: false,
};

function state(over: Partial<Record<string, unknown>>): InvoiceEditorState {
  return {
    correctionBasis: null,
    discountText: "",
    editable: true,
    exemptionReason: "",
    kind: "rechnung",
    issueDate: "2026-02-10",
    kleinunternehmer: false,
    kleinunternehmerStand: stand,
    paidOn: "",
    paidVia: "",
    paymentMethod: "ueberweisung",
    planRows: [],
    quote: false,
    replaces: null,
    serviceFrom: "",
    serviceTo: "",
    skontoRows: [],
    taxDetails: { exemption: null, ancillary: null, foreignPlace: null, assetDisposal: false },
    taxTreatment: "kleinunternehmer",
    ...over,
  } as unknown as InvoiceEditorState;
}

const lines = { parsed: [], deductionPreview: [], grossPrices: false, foreign: false } as unknown as Parameters<typeof editorPayment>[1];

describe("Editor: § 19 nach dem Wechsel beim Rechnungsaustausch (#2014, Review #2851)", () => {
  it("Ersatz ohne eigenen Leistungszeitraum: Leistungstag des Originals aus der Kleinunternehmerzeit, kein Fehler", () => {
    const figures = editorPayment(state({ replaces: { id: "x", number: "RE-1", leistungstag: "2025-12-15" } }), lines, 14, true);
    expect(figures.kleinunternehmerAmLeistungstag).toBe(true);
    expect(figures.taxIssues).toEqual([]);
  });

  it("ohne Original zählt das Rechnungsdatum nach dem Wechsel: § 19 mit Fehler", () => {
    const figures = editorPayment(state({}), lines, 14, true);
    expect(figures.kleinunternehmerAmLeistungstag).toBe(false);
    expect(figures.taxIssues[0]).toContain("Jahr vor Beginn der Regelbesteuerung");
  });

  it("Angebot: kein Leistungstag, Prüfung wie bisher nach dem Stand heute", () => {
    const figures = editorPayment(state({ kind: "angebot", quote: true }), lines, 14, true);
    expect(figures.kleinunternehmerAmLeistungstag).toBeUndefined();
  });
});
