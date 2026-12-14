import { describe, expect, it } from "vitest";
import { offenGrund, privatnutzungText, sichtbareAnlagen } from "./-liste.ts";

/*
 * #530: Ein Fahrrad nach dem Ende der AfA hat keine Zeile im Plan und keinen Buchwert mehr, aber Umsatzsteuer auf die
 * Privatnutzung, und „AfA … buchen“ steht für das Jahr an. Die Liste muss es dann zeigen.
 */
const fahrrad = { vehicle: "fahrrad" as const, listPrice: 4_080_00, vat: true, withCostDeduction: true };
const ohneAfa = { year: null, closing: 0, pending: false };

describe("Liste der Anlagen", () => {
  it("zeigt eine Anlage ohne AfA und Buchwert, wenn sie im Jahr privat genutzt wird", () => {
    const rad = { ...ohneAfa, privateUse: fahrrad, privateUseYear: { months: [1, 2, 3], withdrawal: 0, vat: 3 * 6_08 } };
    const weg = { ...ohneAfa, privateUse: null, privateUseYear: null };
    expect(sichtbareAnlagen([rad, weg])).toEqual([rad]);
  });

  it("zeigt das Fahrrad nach der AfA als offen, solange die Umsatzsteuer nicht gebucht ist", () => {
    const rad = { ...ohneAfa, pending: true, privateUse: fahrrad, privateUseYear: { months: [1], withdrawal: 0, vat: 6_08 } };
    expect(offenGrund(rad)).toBe("Privatnutzung nicht gebucht");
    expect(offenGrund({ ...rad, year: { depreciation: 489_80, disposal: 0 } })).toBe("AfA nicht gebucht");
    expect(offenGrund({ ...rad, pending: false })).toBeNull();
  });

  it("nennt beim Fahrrad die Umsatzsteuer, beim Pkw die Entnahme", () => {
    expect(privatnutzungText({ ...ohneAfa, privateUse: fahrrad, privateUseYear: { months: [1], withdrawal: 0, vat: 6_08 } })).toMatch(
      /^ · Privatnutzung, Umsatzsteuer 6,08\s€$/,
    );
    const pkw = { listPrice: 40_000_00, drive: "verbrenner" as const, rate: 100 as const, vat: true };
    expect(privatnutzungText({ ...ohneAfa, privateUse: pkw, privateUseYear: { months: [1], withdrawal: 400_00, vat: 60_80 } })).toMatch(
      /^ · Privatnutzung 400,00\s€$/,
    );
    expect(privatnutzungText({ ...ohneAfa, privateUse: pkw, privateUseYear: { months: [], withdrawal: 0, vat: 0 } })).toBe("");
  });
});
