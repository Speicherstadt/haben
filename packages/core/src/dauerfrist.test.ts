import { describe, expect, it } from "vitest";
import {
  dauerfristActive,
  dauerfristFrequency,
  sondervorauszahlung,
  sondervorauszahlungFor,
  sondervorauszahlungTermin,
  type DauerfristSetting,
} from "./dauerfrist.ts";
import type { VatFrequency } from "./voranmeldungszeitraum.ts";

/** Einstellungen eines Jahres aus „ab Monat: Abgabe“ */
const jahr = (year: number, ...ab: [number, VatFrequency][]) => ab.map(([fromMonth, frequency]) => ({ year, fromMonth, frequency }));

describe("Abgabeart des Jahres für die Dauerfristverlängerung (#2648)", () => {
  // § 47 Abs. 1 UStDV: Wer die Voranmeldungen monatlich zu übermitteln hat, bekommt die Verlängerung nur mit
  // Sondervorauszahlung auf die Steuer des Kalenderjahres; ein ganzes Jahr monatlich verlangt die Vorschrift nicht.
  it("monatlich, sobald ein Zeitraum des Jahres monatlich ist", () => {
    expect(dauerfristFrequency(jahr(2025, [1, "monatlich"]), 2025, null)).toBe("monatlich");
    expect(dauerfristFrequency(jahr(2025, [1, "vierteljaehrlich"], [4, "monatlich"]), 2025, null)).toBe("monatlich");
    expect(dauerfristFrequency(jahr(2025, [1, "monatlich"], [7, "vierteljaehrlich"]), 2025, null)).toBe("monatlich");
    expect(dauerfristFrequency(jahr(2025, [1, "keine"], [10, "monatlich"]), 2025, null)).toBe("monatlich");
  });
  it("nur Quartale: vierteljährlich, ohne Sondervorauszahlung", () => {
    expect(dauerfristFrequency(jahr(2025, [1, "vierteljaehrlich"]), 2025, null)).toBe("vierteljaehrlich");
    expect(dauerfristFrequency(jahr(2025, [1, "keine"], [7, "vierteljaehrlich"]), 2025, null)).toBe("vierteljaehrlich");
    // Ab April 2025 monatlich, ab 2026 wieder vierteljährlich: 2026 ohne Sondervorauszahlung
    expect(dauerfristFrequency([...jahr(2025, [1, "vierteljaehrlich"], [4, "monatlich"]), ...jahr(2026, [1, "vierteljaehrlich"])], 2026, null)).toBe(
      "vierteljaehrlich",
    );
  });
  it("befreit das ganze Jahr: keine", () => {
    expect(dauerfristFrequency(jahr(2025, [1, "keine"]), 2025, null)).toBe("keine");
  });
  it("ohne Einstellung monatlich, wie überall in Haben", () => {
    expect(dauerfristFrequency([], 2025, null)).toBe("monatlich");
  });
  // Selbstprüfung #2715: Im Jahr der Gründung gibt es vor dem Gründungsmonat keine Voranmeldung; Abgabeart und Termin
  // der Sondervorauszahlung zählen deshalb dieselben Zeiträume, sonst zeigt die Karte keine und der Antrag verlangt eine
  it("im Jahr der Gründung erst die Zeiträume ab dem Gründungsmonat, wie beim Termin", () => {
    // Januar bis Juni ohne Einstellung monatlich, aber vor der Gründung im August
    expect(dauerfristFrequency(jahr(2026, [7, "vierteljaehrlich"]), 2026, "2026-08-03")).toBe("vierteljaehrlich");
    expect(dauerfristFrequency(jahr(2026, [1, "monatlich"], [7, "vierteljaehrlich"]), 2026, "2026-09-15")).toBe("vierteljaehrlich");
    expect(dauerfristFrequency(jahr(2026, [1, "vierteljaehrlich"], [10, "monatlich"]), 2026, "2026-08-03")).toBe("monatlich");
    // Ein anderes Jahr als das der Gründung zählt ganz
    expect(dauerfristFrequency(jahr(2027, [1, "monatlich"], [7, "vierteljaehrlich"]), 2027, "2026-08-03")).toBe("monatlich");
  });
  // Review #2648, Runde 4: Ein Quartal zählt mit seinem letzten Monat. Gründung im November oder am 31. Dezember,
  // vierteljährlich: Die Voranmeldung für das 4. Quartal gibt es (§ 18 Abs. 2 Satz 1 UStG), also vierteljährlich, nicht
  // befreit; sonst lehnte der Antrag die Verlängerung für das Gründungsjahr ab.
  it("Gründung im letzten Quartal, vierteljährlich: das Quartal der Gründung zählt (Review #2648, Runde 4)", () => {
    expect(dauerfristFrequency(jahr(2026, [1, "vierteljaehrlich"]), 2026, "2026-11-02")).toBe("vierteljaehrlich");
    expect(dauerfristFrequency(jahr(2026, [1, "vierteljaehrlich"]), 2026, "2026-12-31")).toBe("vierteljaehrlich");
  });
});

describe("Termin der Sondervorauszahlung (#2648)", () => {
  // § 48 Abs. 1 Satz 1 und Abs. 2 UStDV: zum gesetzlichen Termin der ersten Voranmeldung, für die die Verlängerung
  // mit Sondervorauszahlung gilt, also des ersten monatlichen Zeitraums, ohne die Verlängerung
  it("ganz monatlich: der 10. Februar, Termin der Voranmeldung für Januar", () => {
    expect(sondervorauszahlungTermin(jahr(2025, [1, "monatlich"]), 2025, null, null)).toEqual({ zeitraum: { year: 2025, month: 1 }, datum: "2025-02-10" });
    expect(sondervorauszahlungTermin(jahr(2025, [1, "monatlich"], [7, "vierteljaehrlich"]), 2025, null, null)?.datum).toBe("2025-02-10");
  });
  it("vierteljährlich, ab April monatlich: Termin der Voranmeldung für April; der 10.05.2025 ist ein Samstag", () => {
    expect(sondervorauszahlungTermin(jahr(2025, [1, "vierteljaehrlich"], [4, "monatlich"]), 2025, "BY", null)).toEqual({
      zeitraum: { year: 2025, month: 4 },
      datum: "2025-05-12",
    });
  });
  it("ohne monatlichen Zeitraum keiner", () => {
    expect(sondervorauszahlungTermin(jahr(2025, [1, "vierteljaehrlich"]), 2025, null, null)).toBeNull();
    expect(sondervorauszahlungTermin(jahr(2025, [1, "keine"]), 2025, null, null)).toBeNull();
  });
  // § 48 Abs. 1 Satz 1, 4 und 5 UStDV: Im ersten Jahr mit dem Antrag, zum Termin der ersten Voranmeldung, für die die
  // Verlängerung gelten soll; vor der Gründung gibt es keine
  it("im Jahr der Gründung: erst der monatliche Zeitraum ab dem Gründungsmonat; der 10.07.2026 ist ein Freitag", () => {
    const monatlich = jahr(2026, [1, "monatlich"]);
    expect(sondervorauszahlungTermin(monatlich, 2026, "BY", "2026-06-15")).toEqual({ zeitraum: { year: 2026, month: 6 }, datum: "2026-07-10" });
    expect(sondervorauszahlungTermin(jahr(2026, [1, "monatlich"], [7, "vierteljaehrlich"]), 2026, null, "2026-09-15")).toBeNull();
  });
  it("andere Jahre als das der Gründung: das ganze Jahr", () => {
    const monatlich = [...jahr(2025, [1, "monatlich"]), ...jahr(2027, [1, "monatlich"])];
    expect(sondervorauszahlungTermin(monatlich, 2027, null, "2026-06-15")?.datum).toBe("2027-02-10");
    expect(sondervorauszahlungTermin(monatlich, 2025, null, "2026-06-15")?.datum).toBe("2025-02-10");
  });
});

describe("sondervorauszahlung (§ 47 UStDV)", () => {
  it("ein Elftel der Vorauszahlungen des Vorjahres, zuzüglich der angerechneten Sondervorauszahlung", () => {
    // 39.000 € Vorauszahlungen und 5.000 € im Dezember angerechnet: 44.000 € / 11 = 4.000 €
    expect(sondervorauszahlung({ vorauszahlungen: 3_900_000, angerechnet: 500_000, months: 12 })).toBe(400_000);
  });
  it("volle Euro, abgeschnitten (Kz 38)", () => {
    // 35.000 € / 11 = 3.181,81 € → 3.181 €
    expect(sondervorauszahlung({ vorauszahlungen: 3_000_000, angerechnet: 500_000, months: 12 })).toBe(318_100);
  });
  it("nur einen Teil des Vorjahres tätig: auf ein Jahr hochgerechnet (Abs. 2)", () => {
    // 11.000 € in vier Monaten → 33.000 € im Jahr → 3.000 €
    expect(sondervorauszahlung({ vorauszahlungen: 1_100_000, angerechnet: 0, months: 4 })).toBe(300_000);
  });
  it("Überschuss: keine Sondervorauszahlung", () => {
    expect(sondervorauszahlung({ vorauszahlungen: -500_000, angerechnet: 0, months: 12 })).toBe(0);
  });
  it("lehnt unmögliche Monate ab", () => {
    expect(() => sondervorauszahlung({ vorauszahlungen: 0, angerechnet: 0, months: 0 })).toThrow();
  });
});

describe("dauerfristActive", () => {
  const settings: DauerfristSetting[] = [
    { year: 2025, active: true, sondervorauszahlung: 300_000 },
    { year: 2027, active: false, sondervorauszahlung: null },
  ];
  it("gilt bis zum Widerruf, auch in Folgejahren", () => {
    expect(dauerfristActive(settings, 2024)).toBe(false);
    expect(dauerfristActive(settings, 2025)).toBe(true);
    expect(dauerfristActive(settings, 2026)).toBe(true);
    expect(dauerfristActive(settings, 2027)).toBe(false);
  });
  it("Sondervorauszahlung nur für das Jahr, für das sie angemeldet ist", () => {
    expect(sondervorauszahlungFor(settings, 2025)).toBe(300_000);
    expect(sondervorauszahlungFor(settings, 2026)).toBe(0);
  });
});
