import { describe, expect, it } from "vitest";
import { offeneZahllast } from "./offene-zahllast.ts";
import { dueDate, lastMonthOfPeriod, type VatPeriod } from "./period.ts";
import { type FiledVatReturn, vatPosten, vatPostenStand } from "./ustva-posten.ts";
import { latestEndedPeriod, type VatFrequency } from "./voranmeldungszeitraum.ts";

/*
 * Offene Umsatzsteuer der Übersicht und der Steuer-Rücklage (#1629), monatlich und vierteljährlich, mit und ohne
 * Dauerfristverlängerung: Die Dauerfrist verschiebt nur die Fälligkeit, nicht den Betrag.
 */

const LEER = { posten: [], zeitraum: { year: 2026, month: 10 }, status: null, voranmeldungenAb: "2026-01", berechnet: 0, gezahlt: 0 } as const;

describe("offeneZahllast", () => {
  describe.each<{ frequency: VatFrequency; vorher: VatPeriod; zuletzt: VatPeriod }>([
    { frequency: "monatlich", vorher: { year: 2026, month: 9 }, zuletzt: { year: 2026, month: 10 } },
    { frequency: "vierteljaehrlich", vorher: { year: 2026, month: 42 }, zuletzt: { year: 2026, month: 43 } },
  ])("$frequency", ({ frequency, vorher, zuletzt }) => {
    it.each([false, true])("Dauerfrist %s: offene Posten und der abgelaufene Zeitraum, nach der Abgabe nur noch die Posten", (dauerfrist) => {
      expect(latestEndedPeriod([{ year: 2026, fromMonth: 1, frequency }], { year: 2026, month: 11 })).toEqual(zuletzt);
      const abgegeben = (id: string, period: VatPeriod, kz83: number): FiledVatReturn => ({
        id,
        ...period,
        kz83,
        correctsId: null,
        abgabeTag: `2026-${String(lastMonthOfPeriod(period).month + 1).padStart(2, "0")}-05`,
      });
      const stand = (returns: FiledVatReturn[]) =>
        vatPostenStand(
          vatPosten(returns, (p) => dueDate(p, "BY", dauerfrist)),
          [{ id: "z", vatReturnId: "vorher", amount: -40_000, bookingDate: "2026-11-02" }],
        ).posten;

      const vorAbgabe = stand([abgegeben("vorher", vorher, 100_000)]);
      expect(offeneZahllast({ ...LEER, zeitraum: zuletzt, posten: vorAbgabe, berechnet: 76_000 }).offen).toBe(60_000 + 76_000);
      expect(offeneZahllast({ ...LEER, zeitraum: zuletzt, status: "draft", posten: vorAbgabe, berechnet: 76_000 }).offen).toBe(60_000 + 76_000);

      const nachAbgabe = stand([abgegeben("vorher", vorher, 100_000), abgegeben("zuletzt", zuletzt, 76_000)]);
      expect(offeneZahllast({ ...LEER, zeitraum: zuletzt, status: "sent", posten: nachAbgabe, berechnet: 76_000 })).toEqual({
        abgegeben: true,
        vorStart: false,
        offen: 60_000 + 76_000,
      });
    });
  });

  it("eine Erstattung mindert weder andere Posten noch den Zeitraum ohne Abgabe", () => {
    expect(offeneZahllast({ ...LEER, posten: [{ offen: -30_000 }, { offen: 19_000 }], berechnet: 7_600 }).offen).toBe(26_600);
    expect(offeneZahllast({ ...LEER, posten: [{ offen: 19_000 }], berechnet: -50_000 }).offen).toBe(19_000);
  });

  it("zieht Zahlungen ohne Bezug nur vom Zeitraum ohne Abgabe ab, höchstens bis 0 €", () => {
    expect(offeneZahllast({ ...LEER, posten: [{ offen: 19_000 }], berechnet: 7_600, gezahlt: 5_000 }).offen).toBe(21_600);
    expect(offeneZahllast({ ...LEER, posten: [{ offen: 19_000 }], berechnet: 7_600, gezahlt: 9_000 }).offen).toBe(19_000);
  });

  it("eine Berichtigung im Entwurf zählt nur mit dem, was zur abgegebenen Voranmeldung dazukommt", () => {
    const berichtigung = { ...LEER, status: "draft", berechnet: 20_900, angemeldet: 19_000 } as const;
    // Die abgegebene ist bezahlt, danach noch offen
    expect(offeneZahllast(berichtigung).offen).toBe(1_900);
    expect(offeneZahllast({ ...berichtigung, posten: [{ offen: 19_000 }] }).offen).toBe(20_900);
    expect(offeneZahllast({ ...berichtigung, berechnet: 15_000 }).offen).toBe(0);
  });

  it("ein Zeitraum vor der ersten Voranmeldung aus Haben zählt nicht, offene Posten und ein Entwurf schon", () => {
    const vorher = { ...LEER, voranmeldungenAb: "2026-11", posten: [{ offen: 1_900 }], berechnet: 7_600 };
    expect(offeneZahllast(vorher)).toEqual({ abgegeben: false, vorStart: true, offen: 1_900 });
    expect(offeneZahllast({ ...vorher, status: "draft" })).toEqual({ abgegeben: false, vorStart: false, offen: 9_500 });
    // Ein Quartal zählt mit seinem letzten Monat
    expect(offeneZahllast({ ...vorher, zeitraum: { year: 2026, month: 43 }, voranmeldungenAb: "2026-09" }).vorStart).toBe(false);
  });
});
