import { describe, expect, it } from "vitest";
import { positionenAusRechnungszeilen } from "./e-rechnung-zeilen.ts";

/*
 * Die Zeilen einer E-Rechnung (BG-25) als Positionen (#1975), ohne Datenbank: Übernommen wird nur, was Haben auch
 * buchen kann. Die Anbindung an den Import prüft e-rechnung-positionen.test.ts.
 */

const zeile = (description: string, net: number, taxRate = 1900) => ({ description, quantity: 1000, net, taxRate });

describe("Rechnungszeilen als Positionen (#1975)", () => {
  it("gibt je Zeile eine Position mit Beschreibung, Satz und Netto", () => {
    const warnings: string[] = [];
    const positionen = positionenAusRechnungszeilen(
      [zeile("Server A", 5000), zeile("Server B", 4000), zeile("Montage", 3000)],
      [{ taxRate: 1900, net: 12_000 }],
      warnings,
    );
    expect(positionen).toEqual([
      { description: "Server A", taxRate: 1900, net: 5000 },
      { description: "Server B", taxRate: 1900, net: 4000 },
      { description: "Montage", taxRate: 1900, net: 3000 },
    ]);
    expect(warnings).toEqual([]);
  });

  it("zählt Steuerzeilen desselben Satzes zusammen (0 % in „Z“ und „E“)", () => {
    const positionen = positionenAusRechnungszeilen(
      [zeile("Ausfuhr", 1000, 0)],
      [
        { taxRate: 0, net: 400 },
        { taxRate: 0, net: 600 },
      ],
      [],
    );
    expect(positionen).toEqual([{ description: "Ausfuhr", taxRate: 0, net: 1000 }]);
  });

  it("lässt alle Zeilen liegen, sobald eine einen Satz über 25 % hat", () => {
    const warnings: string[] = [];
    const positionen = positionenAusRechnungszeilen([zeile("Server A", 5000), zeile("Sonderfall", 500, 2700)], [{ taxRate: 1900, net: 5000 }], warnings);
    expect(positionen).toBeUndefined();
    expect(warnings).toEqual(["Rechnungszeilen nicht als Positionen übernommen: Steuersatz 27\u00a0% wird nicht unterstützt"]);
  });

  it("übernimmt Zeilen zu einem eigenen Satz, etwa 7,8 % eines Land- oder Forstwirts (#696)", () => {
    const warnings: string[] = [];
    const positionen = positionenAusRechnungszeilen([zeile("Brennholz", 25_000, 780), zeile("Äpfel", 1_000, 780)], [{ taxRate: 780, net: 26_000 }], warnings);
    expect(positionen).toEqual([
      { description: "Brennholz", taxRate: 780, net: 25_000 },
      { description: "Äpfel", taxRate: 780, net: 1_000 },
    ]);
    expect(warnings).toEqual([]);
  });

  it("lässt alle Zeilen liegen, wenn je Satz nicht das Netto der Steuerübersicht zusammenkommt", () => {
    const warnings: string[] = [];
    // Ein Gesamtrabatt (BG-20) steht auf keiner Zeile: 80,00 € Zeilen gegen 72,00 € Bemessungsgrundlage
    const positionen = positionenAusRechnungszeilen([zeile("Server A", 5000), zeile("Montage", 3000)], [{ taxRate: 1900, net: 7200 }], warnings);
    expect(positionen).toBeUndefined();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("bei 19 % Zeilen");
    expect(warnings[0]).toContain("72,00");
  });

  it("lässt alle Zeilen liegen, wenn ein Satz der Steuerübersicht keine Zeile hat", () => {
    const warnings: string[] = [];
    const positionen = positionenAusRechnungszeilen(
      [zeile("Server A", 5000)],
      [
        { taxRate: 1900, net: 5000 },
        { taxRate: 700, net: 700 },
      ],
      warnings,
    );
    expect(positionen).toBeUndefined();
    expect(warnings).toEqual(["Rechnungszeilen nicht als Positionen übernommen: bei 7 % keine Zeile, Rechnung 7,00\u00a0€"]);
  });

  it("lässt alle Zeilen liegen, wenn ein Satz Plus- und Minuszeilen hat", () => {
    const warnings: string[] = [];
    const positionen = positionenAusRechnungszeilen([zeile("Server A", 5000), zeile("Gutschrift", -1000)], [{ taxRate: 1900, net: 4000 }], warnings);
    expect(positionen).toBeUndefined();
    expect(warnings).toEqual(["Rechnungszeilen nicht als Positionen übernommen: 19 % hat Plus- und Minuszeilen"]);
  });

  it("lässt eine Zeile ohne Betrag weg, die anderen bleiben", () => {
    const positionen = positionenAusRechnungszeilen([zeile("Gratisprobe", 0), zeile("Server A", 5000)], [{ taxRate: 1900, net: 5000 }], []);
    expect(positionen).toEqual([{ description: "Server A", taxRate: 1900, net: 5000 }]);
  });

  it("bleibt ohne Zeilen und ohne verwertbares Netto still beim bisherigen Weg", () => {
    const warnings: string[] = [];
    expect(positionenAusRechnungszeilen([], [{ taxRate: 1900, net: 1000 }], warnings)).toBeUndefined();
    expect(positionenAusRechnungszeilen([zeile("Gratisprobe", 0)], [], warnings)).toBeUndefined();
    expect(warnings).toEqual([]);
  });
});
