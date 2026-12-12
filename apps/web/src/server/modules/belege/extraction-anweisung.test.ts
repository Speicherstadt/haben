import { describe, expect, it } from "vitest";
import { EXTRACTION_INSTRUCTIONS } from "./extraction-schema.ts";

/*
 * Der Auftrag an die Auslesung für die Nummer eines Anschreibens (#3007, TF3 von #3011). Ein Versorger druckt in einem
 * Anschreiben eine Referenz, die er selbst „Rechnungsnummer“ nennt, und daneben die Vertragsnummer; eine Rechnung ist
 * das Schreiben nicht. Seit Weg B (#3011) fängt `belegEinordnung` den Fall auch selbst auf, solange die gedruckte Referenz
 * mit der Vertragsnummer beginnt; der Satz an die Auslesung bleibt trotzdem, damit die Nummer nicht erst gelesen wird.
 * Gemessen am 12.12.2026 an einem solchen Schreiben, je drei Läufe durch
 * `extractDocument` mit demselben Modell: vorher kam die 20-stellige Nummer zurück (die ersten neun Ziffern sind die
 * Vertragsnummer) dazu Belegdatum 24.01.2026, Status „zu prüfen“; mit dem Satz unten null und Status „kein Beleg“.
 * Dieser Test hält den Satz fest, nicht die Antwort des Modells — die hängt am eingerichteten Dienst.
 */
describe("Anweisung an die Auslesung: Nummer eines Anschreibens (#3007)", () => {
  it("eine Nummer ohne abgerechnete Leistung und ohne Rechnungsdatum ist keine Rechnungsnummer, auch wenn sie so beschriftet ist", () => {
    expect(EXTRACTION_INSTRUCTIONS).toContain(
      "druckt ein Anschreiben eine Nummer nur als Referenz, obwohl es keine Leistung abrechnet und kein Rechnungsdatum trägt",
    );
    expect(EXTRACTION_INSTRUCTIONS).toContain("ist das keine Rechnungsnummer, auch wenn das Schreiben sie selbst so beschriftet");
  });

  it("die Vertrags-, Kunden-, Zähler- oder Geschäftsnummer gehört dann in vertragsnummer", () => {
    expect(EXTRACTION_INSTRUCTIONS).toContain("sonst null und die Nummer in vertragsnummer");
  });

  it("eine Abschlagsrechnung bleibt ein Beleg", () => {
    expect(EXTRACTION_INSTRUCTIONS).toContain("eine Abschlagsrechnung ist dagegen ein Beleg");
  });
});
