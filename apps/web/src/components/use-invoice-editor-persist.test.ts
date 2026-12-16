import { describe, expect, it, vi } from "vitest";
import type { ParsedLine } from "../lib/editor-lines.ts";
import { deliveryValues } from "./DeliveryAddressFields.tsx";

// Nur die Entwürfe, wie der Editor sie speichert: Server-Funktionen und Datenbank bleiben draußen
vi.mock("../server/functions/invoices.ts", () => ({
  finalizeInvoiceDraft: () => undefined,
  removeInvoiceDraft: () => undefined,
  saveInvoiceDraft: () => undefined,
}));
vi.mock("../server/functions/quotes.ts", () => ({
  finalizeQuoteDraft: () => undefined,
  removeQuoteDraft: () => undefined,
  saveQuoteDraft: () => undefined,
}));

import { draftInput, quoteDraftInput } from "./use-invoice-editor-persist.ts";

const zeile = (description: string, layout: Partial<ParsedLine> = {}): ParsedLine => ({
  description,
  detail: "",
  itemNumber: "",
  quantity: 1000,
  unit: "Psch.",
  unitPrice: 80_000,
  taxRate: 1900,
  discount: null,
  kind: null,
  arbeitskosten: false,
  heading: "",
  subtotalAfter: false,
  hidePrice: false,
  valid: true,
  discountError: false,
  ...layout,
});

/** Was draftInput vom Editor liest; der Rest bleibt leer */
const editor = (parsed: ParsedLine[], kind: "rechnung" | "angebot") =>
  ({
    parsed,
    kind,
    quote: kind === "angebot",
    skonto: { stufen: [] },
    initial: { paymentTermDays: 14 },
    exchangeRate: "",
    deducted: [],
    plan: { rows: [] },
    delivery: deliveryValues(null),
  }) as never;

describe("Gliederung beim Speichern im Editor (#2084)", () => {
  // Pos. 1 hat noch keinen Preis und fällt beim Speichern weg; ihre Überschrift gehört dann über Pos. 2
  const parsed = [
    zeile("Konzept", { heading: "Paket Website", valid: false }),
    zeile("Gestaltung", { subtotalAfter: true }),
    zeile("Schulung", { heading: "Zusätzlich" }),
  ];
  const gliederung = (lines: { description: string; heading?: string; subtotalAfter?: boolean }[]) =>
    lines.map(({ description, heading, subtotalAfter }) => ({ description, heading, subtotalAfter }));
  const erwartet = [
    { description: "Gestaltung", heading: "Paket Website", subtotalAfter: true },
    { description: "Schulung", heading: "Zusätzlich", subtotalAfter: false },
  ];

  it("gibt in der Rechnung die Überschrift einer unvollständigen Position an die nächste ihres Abschnitts", () => {
    expect(gliederung(draftInput(editor(parsed, "rechnung")).lines)).toEqual(erwartet);
  });

  it("gibt im Angebot die Überschrift einer unvollständigen Position an die nächste ihres Abschnitts", () => {
    expect(gliederung(quoteDraftInput(editor(parsed, "angebot")).lines)).toEqual(erwartet);
  });
});
