import { describe, expect, it, vi } from "vitest";
import { betragszeileAus } from "../lib/betragszeile.ts";
import { dauerbelegErrors } from "./DauerbelegForm.tsx";
import type { DauerbelegState } from "./DauerbelegTeile.tsx";

// Die Kontaktauswahl des Formulars zieht die Server Functions und damit die Umgebungsprüfung nach; hier wird nichts davon
// gebraucht, geprüft werden nur die Fehler je Feld
vi.mock("../server/functions/contacts.ts", () => ({ getContactDetail: vi.fn(), saveContact: vi.fn() }));
vi.mock("../server/functions/bankverbindungen.ts", () => ({ getBankverbindungAuswahl: vi.fn() }));

/*
 * Wechsel der Kategorie der Vorlage bei gesetzter Fläche (#2875): Eine Fläche gibt es nur bei Miete (`flaecheIssues` in
 * `packages/core`, wie am Beleg). Eine Position, die die geladene Kategorie trägt, folgt dem Wechsel; ihre Fläche kann das
 * nicht. Der Hinweis gehört deshalb an die sichtbare Position — nicht erst nach dem Speichern an die ausgeblendete Entnahme,
 * die das Formular gar nicht zeigt.
 */

const MIETE = "aaaaaaaa-1111-4111-8111-111111111111";
const ENTNAHME = "bbbbbbbb-2222-4222-8222-222222222222";
const HINWEIS =
  "Für Telefon gibt es keinen Privatanteil nach Fläche; möglich ist er nur bei Miete für Geschäftsräume und beim häuslichen Arbeitszimmer. Entferne die Zeile.";

const zustand = (category: string): DauerbelegState => ({
  name: "Büromiete Hafenstraße",
  supplierName: "Hafen Immobilien",
  supplierUstId: "",
  supplierContactId: null,
  reference: "",
  category,
  payment: "bank",
  note: "",
  recurrence: "P1M",
  nextDate: "2026-09-01",
  endDate: "",
  dueDays: "3",
});

/** Geladen war Miete: eine Position mit dem ganzen Betrag, darunter die Entnahme nach Fläche; gewählt ist `gewaehlt` */
const mitFlaeche = (gewaehlt: string) =>
  dauerbelegErrors(
    zustand(gewaehlt),
    [
      { ...betragszeileAus(1, 1900, 100_000, 19_000, false, false), category: "miete", zeilenKey: MIETE },
      {
        ...betragszeileAus(2, 1900, 0, 0, true, false),
        category: "privatentnahme",
        zeilenKey: ENTNAHME,
        parentKey: MIETE,
        flaeche: { business: "14,77", total: "80,42" },
      },
    ],
    "ausweis",
    false,
    119_000,
    false,
    "miete",
  );

describe("Kategorie der Vorlage mit gesetzter Fläche (#2875)", () => {
  it("der Wechsel auf Telefon meldet sich an der sichtbaren Position, statt beim Speichern an der ausgeblendeten Entnahme", () => {
    expect(mitFlaeche("telefon")["flaeche-2"]).toBe(HINWEIS);
  });

  it("bei Miete bleibt die Fläche ohne Fehler", () => {
    expect(mitFlaeche("miete")["flaeche-2"]).toBeNull();
  });

  it("eine Entnahme nach Prozent ohne Fläche stört den Wechsel nicht", () => {
    // Ohne Fläche darf die Vorlage ihre Kategorie wechseln (#1975); die Entnahme zieht als eigene Position nicht mit
    const ohneFlaeche = dauerbelegErrors(
      zustand("telefon"),
      [
        { ...betragszeileAus(1, 1900, 100_000, 19_000, false, false), zeilenKey: MIETE },
        { ...betragszeileAus(2, 1900, 25_000, 4_750, false, false), category: "privatentnahme", zeilenKey: ENTNAHME, parentKey: MIETE },
      ],
      "ausweis",
      false,
      119_000,
      false,
      "miete",
    );
    expect(ohneFlaeche["flaeche-2"]).toBeUndefined();
  });
});
