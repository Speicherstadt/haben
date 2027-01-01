import type { KleinunternehmerStand } from "@haben/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

vi.mock("../../../components/ContactCombobox.tsx", () => ({ ContactCombobox: () => null, savedAsChoice: () => null }));
vi.mock("../../../components/NewContactDialog.tsx", () => ({ NewContactDialog: () => null }));
vi.mock("./-beleg-bezahlung.tsx", () => ({ Bezahlung: () => null }));
vi.mock("./-beleg-umsaetze.tsx", () => ({ BelegUmsaetze: () => null }));

import { Belegdaten } from "./-beleg-belegdaten.tsx";

/** Erwerb mit Rechnung vom `documentDate`; `kleinunternehmerStand` endet mit dem heutigen Stand der Firma */
const zeichne = (kleinunternehmerStand: KleinunternehmerStand, documentDate: string, gebucht: { vorsteuerAbzug: boolean } | null) =>
  renderToStaticMarkup(
    createElement(Belegdaten, {
      datum: null,
      f: {
        fieldsDisabled: true,
        readOnly: true,
        invoiceNumber: "NL-1",
        documentDate,
        dueDate: "",
        serviceFrom: "",
        serviceTo: "",
        running: false,
        reverseCharge: "ig_erwerb",
        error: () => undefined,
        touch: (fn: unknown) => fn,
      } as never,
      data: {
        document: {
          extractedBy: "manuell",
          status: gebucht ? "gebucht" : "offen",
          lockedAt: gebucht && "2026-09-16T10:00:00.000Z",
          vorsteuerAbzug: gebucht?.vorsteuerAbzug ?? true,
          reverseCharge: "ig_erwerb",
        },
        kleinunternehmer: kleinunternehmerStand.aktuell,
        ohneVorsteuerabzug: false,
        kleinunternehmerStand,
        suppliers: [],
        referenzen: { buyerOrderReference: "", despatchAdviceReference: "" },
      } as never,
    }),
  );

const MIT_ABZUG = "Vorsteuer in Kz 61";
const OHNE_ABZUG = "keine Vorsteuer in Kz 61";
const kz61 = (...args: Parameters<typeof zeichne>) => /[^,.]*Kz 61/.exec(zeichne(...args))?.[0].trim();

/** Regelbesteuert bis 2025, Kleinunternehmer ab 2026 und umgekehrt */
const zumKleinunternehmer: KleinunternehmerStand = {
  aenderungen: [
    { date: "2025-01-02", value: false },
    { date: "2026-01-10", value: true },
  ],
  aktuell: true,
};
const zurRegelbesteuerung: KleinunternehmerStand = { aenderungen: [{ date: "2026-01-01", value: false, ab: true }], aktuell: false };

it("gebuchter Erwerb mit Vorsteuer, Firma inzwischen Kleinunternehmer: Der Beleg nennt weiter Kz 61", () => {
  expect(kz61(zumKleinunternehmer, "2026-09-15", { vorsteuerAbzug: true })).toBe(MIT_ABZUG);
});

// Wie beim Buchen entscheidet der Tag der Leistung (UStAE 15.1 Abs. 5 und 6)
it("Erwerb nach einem Wechsel: Die Erklärung folgt dem Tag der Leistung", () => {
  expect(kz61(zumKleinunternehmer, "2025-12-10", null)).toBe(MIT_ABZUG);
  expect(kz61(zumKleinunternehmer, "2026-01-05", null)).toBe(OHNE_ABZUG);
  expect(kz61(zurRegelbesteuerung, "2025-12-10", null)).toBe(OHNE_ABZUG);
  expect(kz61(zurRegelbesteuerung, "2026-01-05", null)).toBe(MIT_ABZUG);
  expect(kz61(zurRegelbesteuerung, "2025-12-10", { vorsteuerAbzug: false })).toBe(OHNE_ABZUG);
});
