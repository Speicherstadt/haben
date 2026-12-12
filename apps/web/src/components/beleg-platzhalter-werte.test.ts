import { unknownPlaceholders } from "@haben/core";
import { texts } from "@haben/dokumente/i18n";
import { describe, expect, it } from "vitest";
import { BELEG_NAMEN, belegPlatzhalter } from "./beleg-platzhalter-werte.ts";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

// Das Menü verspricht die Werte, die Vorschau und Festschreiben einsetzen (rechnungsWerte mit texts(language, currency))
const editor = (language: "de" | "en", kind: "rechnung" | "angebot" = "rechnung") =>
  ({
    kind,
    quote: kind === "angebot",
    variant: null,
    language,
    nextNumber: "RE-2026-0042",
    issueDate: "2026-11-02",
    dueDate: "2026-11-16",
    validUntil: "2026-12-02",
    serviceFrom: "2026-10-01",
    serviceTo: "2026-10-31",
    previewGross: 119_000,
    currencyCode: "EUR",
    contact: { name: "Musterhof Ltd" },
    contactPersons: [{ id: "p1", name: "Mara Beispiel" }],
    contactPersonId: "p1",
    bankverbindungen: [],
    bankverbindungId: "",
  }) as unknown as InvoiceEditorModel;

const werte = (e: InvoiceEditorModel) => Object.fromEntries(belegPlatzhalter(e, "Mustermann IT").flatMap((g) => g.items.map((i) => [i.key, i.value])));

describe("belegPlatzhalter", () => {
  it("setzt Art, Datum und Betrag einer englischen Rechnung wie auf dem Blatt", () => {
    const t = texts("en", "EUR");
    expect(werte(editor("en"))).toMatchObject({
      art: t.titles.rechnung,
      ansprechpartner: "Mara Beispiel",
      datum: t.date("2026-11-02"),
      faellig: t.date("2026-11-16"),
      betrag: t.money(119_000),
      leistungszeitraum: `${t.date("2026-10-01")} – ${t.date("2026-10-31")}`,
    });
  });

  it("zeigt eine deutsche Rechnung deutsch und ohne {gueltig}", () => {
    const w = werte(editor("de"));
    expect(w).toMatchObject({ art: "Rechnung", datum: "02.11.2026", betrag: texts("de").money(119_000) });
    expect(w).not.toHaveProperty("gueltig");
  });

  it("nennt beim Angebot die Gültigkeit statt der Fälligkeit", () => {
    const w = werte(editor("de", "angebot"));
    expect(w).toMatchObject({ art: "Angebot", gueltig: "02.12.2026" });
    expect(w).not.toHaveProperty("faellig");
  });

  it("lässt die IBAN ohne gewähltes Zahlungskonto weg", () => {
    expect(werte(editor("de")).iban).toBeUndefined();
  });

  it("zählt {gueltig} in der Rechnung nicht als unbekannt: Die Ersetzung setzt es leer ein, statt es stehen zu lassen", () => {
    expect(unknownPlaceholders("Gültig bis {gueltig}, fällig {faellig}, {foo}", BELEG_NAMEN)).toEqual(["foo"]);
  });
});
