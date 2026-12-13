import { describe, expect, it } from "vitest";
import { EXTRACTION_INSTRUCTIONS } from "./extraction-schema.ts";

/*
 * Der Auftrag an die Auslesung für die Nummer eines Anschreibens (#3007, TF3 von #3011). Ein Versorger druckt in einem
 * Anschreiben eine Referenz, die er selbst „Rechnungsnummer“ nennt, und daneben die Vertragsnummer; eine Rechnung ist
 * das Schreiben nicht. Die Einordnung kann es nicht auffangen: `belegEinordnung` lässt eine künftige Forderung nur dann
 * als „kein Beleg“ durch, wenn die Rechnungsnummer leer oder die Vertragsnummer ist, und die gelesene Nummer ist länger.
 * Also muss die Auslesung sie weglassen. Gemessen am 12.12.2026 an einem solchen Schreiben, je drei Läufe durch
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
    expect(EXTRACTION_INSTRUCTIONS).toContain("sonst null und die Nummer in die Liste vertragsnummer");
    // #3011: alle Nummern als Liste, jede wie gedruckt
    expect(EXTRACTION_INSTRUCTIONS).toContain(
      "trage dort alle Vertrags-, Kunden-, Zähler- und Geschäftsnummern ein, die das Dokument nennt, jede so, wie sie gedruckt steht",
    );
  });

  it("eine Abschlagsrechnung bleibt ein Beleg", () => {
    expect(EXTRACTION_INSTRUCTIONS).toContain("eine Abschlagsrechnung ist ebenso ein Beleg");
  });

  it("ein Abschlagsplan mit Entgelt und ausgewiesener Steuer bleibt ein Beleg, auch ohne Rechnungsnummer", () => {
    // § 14 Abs. 4 UStG mit § 31 Abs. 1 UStDV (Vorgabe des Maintainers, #3007/#3011): Ein Plan mit allen
    // Rechnungsangaben ist die Rechnung; der Anwendungserlass zu 14.1 Abs. 2 ist mit der E-Rechnung überholt
    expect(EXTRACTION_INSTRUCTIONS).toContain(
      "nennt ein Abschlagsplan dagegen ein Entgelt und die darauf entfallende Steuer, setze kuenftigeForderung auf false",
    );
    expect(EXTRACTION_INSTRUCTIONS).toContain("Er ist die Rechnung über die Abschläge (§ 14 Abs. 4 UStG mit § 31 Abs. 1 UStDV)");
  });

  it("ein Abschlagsplan mit Entgelt ohne ausgewiesene Steuer entscheidet nach der eigenen Rechnungsnummer", () => {
    // Der Fall fiel vorher in keinen der beiden Zweige (Befund zu #3011, Nebenbefund 3): weder „ohne Entgelt und ohne
    // ausgewiesene Steuer“ noch „mit Entgelt und Steuer“. Ohne eigene Nummer bleibt es die sichere Seite.
    expect(EXTRACTION_INSTRUCTIONS).toContain(
      "nennt er ein Entgelt, aber keine Steuer (etwa als Kleinunternehmer), entscheidet die eigene Rechnungsnummer: mit eigener Nummer false, ohne sie true",
    );
  });

  it("die Abschlagszahlung wird eigens abgefragt, weil der Hinweis am Beleg daran hängt (B3 zu #3011)", () => {
    // Der reale Fall meldet keine künftige Forderung: Der Abschlagsplan mit Entgelt und Steuer ist die Rechnung über die
    // Abschläge. Ohne eigene Beobachtung hätte der Hinweis „keine abgerechnete Leistung“ keine Grundlage in der Antwort.
    expect(EXTRACTION_INSTRUCTIONS).toContain(
      "Setze abschlagszahlung auf true, wenn das Dokument einen Abschlag oder eine Vorauszahlung auf eine noch nicht erbrachte Leistung nennt oder ankündigt",
    );
    expect(EXTRACTION_INSTRUCTIONS).toContain("abschlagszahlung trägt nur den Hinweis am Beleg und ändert die Einordnung nicht");
  });
});
