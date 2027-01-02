import { describe, expect, it } from "vitest";
import { hinweisTexte, type HinweiseKonto } from "./liquiditaet-hinweise.ts";

/*
 * Hinweise zum Startwert der Liquiditätsvorschau (#1381), die der Hinweiskasten der Seite und der Export (#2539)
 * gemeinsam nennen. Alle Daten sind erfunden.
 */

const konto = (extra: Partial<HinweiseKonto> = {}): HinweiseKonto => ({
  name: "Giro",
  zweck: "geschaeft",
  stand: 1000_00,
  alt: false,
  datum: "2026-12-09",
  bankstand: null,
  seit: null,
  offeneUmsaetze: 0,
  ...extra,
});

describe("hinweisTexte", () => {
  it("nichts ohne Auffälligkeiten; was in der Vorschau fehlt, steht danach", () => {
    expect(hinweisTexte([konto()], [])).toEqual([]);
    expect(hinweisTexte([konto()], ["Ein Darlehen ohne zugeordnete Rate."])).toEqual(["Ein Darlehen ohne zugeordnete Rate."]);
  });

  it("fehlender Stand: im Startwert, bei einer Rücklage in der Rücklage", () => {
    expect(hinweisTexte([konto({ stand: null })], [])).toEqual(["Für Giro kennt Haben keinen Kontostand; er fehlt im Startwert."]);
    expect(hinweisTexte([konto({ stand: null, zweck: "ruecklage" })], [])).toEqual(["Für Giro kennt Haben keinen Kontostand; er fehlt in der Rücklage."]);
  });

  it("alter Stand und Dienstleister ohne Anfangsbestand nennen ihr Datum", () => {
    expect(hinweisTexte([konto({ alt: true, datum: "2026-12-01" })], [])).toEqual(["Der Kontostand von Giro ist vom 01.12.2026."]);
    // Ohne `alt` ist ein Datum kein Hinweis
    expect(hinweisTexte([konto({ datum: "2026-12-01" })], [])).toEqual([]);
    expect(hinweisTexte([konto({ seit: "2026-11-01" })], [])).toEqual([
      "Für Giro zählt nur die Summe der Umsätze seit 01.11.2026; den Anfangsbestand trägst du unter Bank bei „Name und Zweck“ ein.",
    ]);
  });

  it("offene Umsätze als Zahlwort, ein Umsatz im Singular", () => {
    expect(hinweisTexte([konto({ offeneUmsaetze: 1 })], [])).toEqual([
      "1 Umsatz ist noch nicht zugeordnet; die Rechnung oder der Beleg dazu kann hier noch als offen zählen.",
    ]);
    expect(hinweisTexte([konto({ offeneUmsaetze: 3 }), konto({ name: "Steuer", zweck: "steuer", offeneUmsaetze: 2 })], [])).toEqual([
      "5 Umsätze sind noch nicht zugeordnet; die Rechnung oder der Beleg dazu kann hier noch als offen zählen.",
    ]);
  });
});
