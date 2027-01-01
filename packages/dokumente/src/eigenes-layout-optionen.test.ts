import { DEFAULT_OPTIONS } from "@haben/core";
import { describe, expect, it } from "vitest";
import { renderInvoicePdf, templateInputs } from "./pdf.ts";
import { sampleDocument } from "./samples.ts";

/*
 * Feldvertrag (layout-schema.ts): look.options sind die Optionen eines eingebauten Layouts, bei einem eigenen die aus
 * seiner Angabe (#1472), leer ohne. Ein eigenes Layout bekommt die Daten über pdfFrom; der Briefkopf trägt dann kein
 * eingebautes Layout (withCustomLayout).
 */
describe("look.options für ein eigenes Layout", () => {
  it("ist leer, auch wenn das Standardlayout Klar in der Fassung „Klassisch“ ist", async () => {
    let daten: { look: { options: unknown } } | undefined;
    await renderInvoicePdf({
      ...sampleDocument(),
      pdfFrom: (request) => {
        daten = request.data as typeof daten;
        return new Uint8Array([37, 80, 68, 70]);
      },
    });
    expect(daten?.look.options).toEqual({});
  });

  it("trägt die aufgelöste Wahl eines Layouts, das sich selbst beschreibt, und nur Stellen des Logos, die es kennt (#1472)", () => {
    const werte = [
      { id: "unten", name: "Unten" },
      { id: "seite", name: "Seitlich" },
    ];
    const angabe = { logo: ["links", "rechts"] as const, optionen: [{ id: "fuss", name: "Fuß", werte }] };
    const look = (optionen: Record<string, string>) =>
      (templateInputs({}, { options: { ...DEFAULT_OPTIONS, logoPosition: "mitte" }, eigenesLayout: { angabe, optionen } }) as { look: object }).look;
    expect(look({ fuss: "seite" })).toMatchObject({ options: { fuss: "seite" }, logoPosition: "links", logoLeft: true });
    // Nicht mehr erlaubt oder nie gewählt: der erste Wert
    expect(look({ fuss: "weg", farbe: "rot" })).toMatchObject({ options: { fuss: "unten" } });
  });
});
