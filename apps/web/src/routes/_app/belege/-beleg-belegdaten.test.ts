import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("../../../components/ContactCombobox.tsx", () => ({ ContactCombobox: () => null, savedAsChoice: () => null }));
vi.mock("../../../components/NewContactDialog.tsx", () => ({ NewContactDialog: () => null }));
vi.mock("./-beleg-bezahlung.tsx", () => ({ Bezahlung: () => null }));
vi.mock("./-beleg-umsaetze.tsx", () => ({ BelegUmsaetze: () => null }));

import { Belegdaten } from "./-beleg-belegdaten.tsx";

/** Gebuchter Erwerb; `vorsteuerAbzug` hält fest, wie gebucht wurde, `kleinunternehmer` ist der heutige Stand der Firma */
const zeichne = (vorsteuerAbzug: boolean, kleinunternehmer: boolean) =>
  renderToStaticMarkup(
    createElement(Belegdaten, {
      f: {
        fieldsDisabled: true,
        readOnly: true,
        invoiceNumber: "NL-1",
        documentDate: "2026-09-15",
        dueDate: "",
        serviceFrom: "",
        serviceTo: "",
        running: false,
        reverseCharge: "ig_erwerb",
        error: () => undefined,
        touch: (fn: unknown) => fn,
      } as never,
      data: {
        document: { extractedBy: "manuell", status: "gebucht", lockedAt: "2026-09-16T10:00:00.000Z", vorsteuerAbzug, reverseCharge: "ig_erwerb" },
        kleinunternehmer,
        suppliers: [],
        referenzen: { buyerOrderReference: "", despatchAdviceReference: "" },
      } as never,
    }),
  );

it("gebuchter Erwerb mit Vorsteuer, Firma inzwischen Kleinunternehmer: Der Beleg nennt weiter Kz 61", () => {
  const kz61 = /[^,.]*Kz 61/.exec(zeichne(true, true))?.[0].trim();
  expect(kz61).toBe("Vorsteuer in Kz 61");
});
