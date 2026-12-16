import { describe, expect, it } from "vitest";
import type { DocumentFields, DocumentRows } from "./-beleg-felder.ts";
import { type DocumentFigures, documentInput, kursFuerSpeichern } from "./-beleg-pruefung.ts";

// Ein Formular mit übernommenem USt-Kurs schickt ihn nicht zurück, solange er unverändert im Feld steht (#2138): Stellt
// Haben den Beleg inzwischen um, würde der alte Kurs sonst als eigener Kurs gespeichert
describe("Kurs, den das Belegformular speichert (#2138)", () => {
  it("unveränderter übernommener USt-Kurs: kein Kurs, der Server ermittelt ihn neu", () => {
    expect(kursFuerSpeichern({ exchangeRate: "1,15", exchangeRateGeladen: "1.150000" })).toBeNull();
    expect(kursFuerSpeichern({ exchangeRate: " 1,1500 ", exchangeRateGeladen: "1.150000" })).toBeNull();
  });

  it("geänderter Kurs, eigener Kurs und leeres Feld: wie eingegeben", () => {
    expect(kursFuerSpeichern({ exchangeRate: "1,1202", exchangeRateGeladen: "1.150000" })).toBe("1,1202");
    // Ohne übernommenen USt-Kurs beim Öffnen (eigener Kurs, Tageskurs oder noch keiner)
    expect(kursFuerSpeichern({ exchangeRate: "1,15", exchangeRateGeladen: null })).toBe("1,15");
    expect(kursFuerSpeichern({ exchangeRate: "", exchangeRateGeladen: "1.150000" })).toBe("");
  });
});

// Was saveDocument bekommt: Der Kurs aus kursFuerSpeichern, nicht der Text im Feld (#2138)
describe("documentInput: Kurs eines Fremdwährungsbelegs (#2138)", () => {
  const felder = (exchangeRate: string, exchangeRateGeladen: string | null) =>
    ({
      ...{ supplierName: "Hosting Inc.", supplierUstId: "", supplierContactId: null, invoiceNumber: "A-1", note: "" },
      ...{ documentDate: "2026-11-05", dueDate: "", serviceFrom: "2026-10-07", serviceTo: "2026-10-19", category: "fremdleistung" },
      ...{ ownAccountId: "", payment: "bank", vorsteuerAnteil: "", erstattetBezahltes: false, reverseCharge: true },
      ...{ exchangeRate, exchangeRateGeladen, exchangeRateDate: "", assetMethod: "linear" },
    }) as unknown as DocumentFields;
  const zahlen = { parsed: [], foreign: true, gross: null, currencyCode: "USD", category: "fremdleistung" } as unknown as DocumentFigures;
  const zeilen = { positionen: [], steuerLautBeleg: {}, zusatzSaetze: [], verworfeneSaetze: [], gesamt: "" } as unknown as DocumentRows;

  it("unveränderter übernommener USt-Kurs geht nicht mit, ein geänderter schon", () => {
    expect(documentInput(felder("1,15", "1.150000"), zeilen, zahlen).exchangeRate).toBeNull();
    expect(documentInput(felder("1,1202", "1.150000"), zeilen, zahlen).exchangeRate).toBe("1,1202");
  });
});
