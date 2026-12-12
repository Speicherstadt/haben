import { describe, expect, it } from "vitest";
import { belegEinordnung } from "./beleg-einordnung.ts";

/*
 * Beleg oder nicht (#3007): Die Vertragsbestätigung eines Versorgers kündigt den ersten Abschlag an und rechnet nichts
 * ab; der Mietvertrag ohne Beträge ist die Gegenprobe, die grün bleiben muss. Geprüft wird die Entscheidung selbst, die
 * Antwort des Modells ist hier gestellt.
 */

describe("Vertragsbestätigung und Vertragsnummer (#3007)", () => {
  it("eine angekündigte Zahlung ohne Rechnungsnummer ist kein Beleg", () => {
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: null,
      vertragsnummer: "731 908 244",
    });
    expect(einordnung.keinBeleg).toBe(true);
    expect(einordnung.rechnungsnummer).toBe("");
  });

  it("steht die Vertragsnummer im Feld Rechnungsnummer, fällt sie weg und das Dokument ist kein Beleg", () => {
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: "731 908 244 660 417 28",
      vertragsnummer: "73190824466041728",
    });
    expect(einordnung.keinBeleg).toBe(true);
    expect(einordnung.rechnungsnummer).toBe("");
  });

  it("die Vertragsnummer erscheint nicht als Rechnungsnummer, auch mit Bindestrichen gedruckt", () => {
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: "731-908-244 660 417 28",
      vertragsnummer: "731 908 244 660 417 28",
    });
    expect(einordnung).toEqual({ keinBeleg: true, rechnungsnummer: "" });
  });

  it("eine Abschlagsrechnung mit der Kundennummer als Rechnungsnummer bleibt ein Beleg", () => {
    // Sie rechnet die Leistung ab, die künftige Forderung fehlt deshalb; die Nummer ist die Kundennummer
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: false,
      rechnungsnummer: "731908244",
      vertragsnummer: "731 908 244",
    });
    expect(einordnung).toEqual({ keinBeleg: false, rechnungsnummer: "731908244" });
  });

  it("eine Abschlagsrechnung mit eigener Rechnungsnummer bleibt ein Beleg", () => {
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: "2026-0815",
      vertragsnummer: "731 908 244",
    });
    expect(einordnung.keinBeleg).toBe(false);
    expect(einordnung.rechnungsnummer).toBe("2026-0815");
  });

  it("eine Abschlagsrechnung, deren Betrag die KI als künftige Forderung meldet, gilt wie ein Anschreiben", () => {
    // Dieselbe Antwort wie bei der Vertragsbestätigung (kein-beleg.test.ts): künftige Forderung, Kundennummer als
    // Rechnungsnummer, Rechnungsdatum. Ein Merkmal, das nur die Rechnung trägt, gibt die Antwort nicht her; ohne eines
    // gilt die sichere Seite. Der Doku-Satz nennt diese Grenze (#3011).
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: "731908244",
      vertragsnummer: "731 908 244",
    });
    expect(einordnung).toEqual({ keinBeleg: true, rechnungsnummer: "" });
  });

  it("eine Ankündigung mit einer Nummer, die nicht die Vertragsnummer ist, bleibt ein Beleg", () => {
    // Dann ist die gedruckte Nummer die einzige Rechnungsnummer auf dem Dokument; sie zu verwerfen hieße raten
    const einordnung = belegEinordnung({
      keinBeleg: false,
      kuenftigeForderung: true,
      rechnungsnummer: "4711-0815",
      vertragsnummer: "731 908 244",
    });
    expect(einordnung).toEqual({ keinBeleg: false, rechnungsnummer: "4711-0815" });
  });

  it("eine Beilage laut KI verliert die Vertragsnummer in der Rechnungsnummer", () => {
    // Der Kommentar über der Funktion sagt es zu: die Nummer fällt weg, sobald das Dokument ohnehin kein Beleg ist
    const einordnung = belegEinordnung({
      keinBeleg: true,
      kuenftigeForderung: false,
      rechnungsnummer: "731 908 244",
      vertragsnummer: "731-908-244",
    });
    expect(einordnung).toEqual({ keinBeleg: true, rechnungsnummer: "" });
  });

  it("der Mietvertrag ohne Beträge bleibt kein Beleg", () => {
    expect(belegEinordnung({ keinBeleg: true, kuenftigeForderung: false }).keinBeleg).toBe(true);
  });

  it("eine Rechnung ohne die neuen Felder bleibt, wie sie war", () => {
    const einordnung = belegEinordnung({ rechnungsnummer: "R-1042" });
    expect(einordnung.keinBeleg).toBe(false);
    expect(einordnung.rechnungsnummer).toBe("R-1042");
  });

  it("eine echte Rechnungsnummer bleibt neben einer anderen Vertragsnummer stehen", () => {
    const einordnung = belegEinordnung({ kuenftigeForderung: false, rechnungsnummer: "R-1042", vertragsnummer: "731 908 244" });
    expect(einordnung).toEqual({ keinBeleg: false, rechnungsnummer: "R-1042" });
  });
});
