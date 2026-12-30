import { describe, expect, it } from "vitest";
import {
  dauerfristActive,
  dauerfristActiveAt,
  dauerfristFrequency,
  dauerfristFromMonth,
  dauerfristZeitraeume,
  ersterZeitraumNachAntrag,
  fromMonthOfPeriod,
  gezahlteSondervorauszahlungen,
  sondervorauszahlungTermin,
  type DauerfristSetting,
} from "./dauerfrist.ts";
import { dueDate } from "./period.ts";
import type { VatFrequency } from "./voranmeldungszeitraum.ts";

/*
 * Dauerfristverlängerung mit Beginn im Lauf des Jahres (#2788): Sie gilt ab der Voranmeldung, bis zu deren gesetzlichem
 * Termin sie beantragt ist (§ 48 Abs. 1 Satz 1 UStDV); die Sondervorauszahlung ist im ersten Jahr mit dem Antrag
 * anzumelden und zu entrichten (Satz 4 und 5), danach zum Termin der ersten Voranmeldung (Abs. 2).
 */

/** Einstellungen eines Jahres aus „ab Monat: Abgabe“ */
const jahr = (year: number, ...ab: [number, VatFrequency][]) => ab.map(([fromMonth, frequency]) => ({ year, fromMonth, frequency }));
const MONATLICH = jahr(2024, [1, "monatlich"]);
const QUARTALE = jahr(2024, [1, "vierteljaehrlich"]);

/** Beispiel des Issues: Antrag am 02.07.2026, die Verlängerung gilt ab Juni */
const AB_JUNI: DauerfristSetting[] = [{ year: 2026, active: true, sondervorauszahlung: 240_000, fromMonth: 6 }];

describe("gilt die Verlängerung für den Zeitraum? (#2788)", () => {
  it("monatlich ab Juni: Mai am 10.06. ohne, Juni am 10.08.2026 mit Verlängerung", () => {
    const mai = { year: 2026, month: 5 };
    const juni = { year: 2026, month: 6 };
    expect(dauerfristActiveAt(AB_JUNI, mai)).toBe(false);
    expect(dauerfristActiveAt(AB_JUNI, juni)).toBe(true);
    expect(dueDate(mai, "BY", dauerfristActiveAt(AB_JUNI, mai))).toBe("2026-06-10");
    expect(dueDate(juni, "BY", dauerfristActiveAt(AB_JUNI, juni))).toBe("2026-08-10");
    // Im Jahr besteht sie trotzdem, für Kz 39 und die Anmeldung der Sondervorauszahlung
    expect(dauerfristActive(AB_JUNI, 2026)).toBe(true);
  });

  it("vierteljährlich ab dem 3. Quartal: das 1. und 2. ohne, das 3. mit Verlängerung", () => {
    const settings: DauerfristSetting[] = [{ year: 2026, active: true, sondervorauszahlung: null, fromMonth: 7 }];
    expect([41, 42, 43, 44].map((month) => dauerfristActiveAt(settings, { year: 2026, month }))).toEqual([false, false, true, true]);
  });

  // Abschnitt 18.4 Abs. 3 Satz 1 UStAE: Die Verlängerung gilt fort, bis sie zurückgenommen oder widerrufen wird
  it("ein Jahr ohne eigenen Eintrag übernimmt die Verlängerung, aber nicht den Beginn", () => {
    expect(dauerfristFromMonth(AB_JUNI, 2026)).toBe(6);
    expect(dauerfristFromMonth(AB_JUNI, 2027)).toBeNull();
    expect(dauerfristActiveAt(AB_JUNI, { year: 2027, month: 1 })).toBe(true);
    expect(dauerfristActiveAt(AB_JUNI, { year: 2025, month: 12 })).toBe(false);
  });

  it("ohne Beginn das ganze Jahr, beendet kein Zeitraum", () => {
    const ganz: DauerfristSetting[] = [{ year: 2026, active: true, sondervorauszahlung: null, fromMonth: null }];
    expect(dauerfristActiveAt(ganz, { year: 2026, month: 1 })).toBe(true);
    const beendet: DauerfristSetting[] = [...ganz, { year: 2027, active: false, sondervorauszahlung: null, fromMonth: null }];
    expect(dauerfristActiveAt(beendet, { year: 2027, month: 12 })).toBe(false);
  });
});

describe("Beginn aus dem Tag des Antrags (§ 48 Abs. 1 Satz 1 UStDV, #2788)", () => {
  const beginn = (tag: string, settings = MONATLICH, foundedOn: string | null = null, year = 2026) =>
    ersterZeitraumNachAntrag(settings, year, { foundedOn, bundesland: "BY", tag });

  it("am 02.07.2026: Juni, denn der Termin für Mai (10.06.) ist vorbei", () => {
    expect(beginn("2026-07-02")).toEqual({ year: 2026, month: 6 });
  });

  it("am Termin selbst noch rechtzeitig, am Tag danach der nächste Zeitraum", () => {
    expect(beginn("2026-07-10")).toEqual({ year: 2026, month: 6 });
    expect(beginn("2026-07-11")).toEqual({ year: 2026, month: 7 });
  });

  it("Termin am Wochenende: der nächste Werktag zählt (§ 108 Abs. 3 AO); der 10.05.2026 ist ein Sonntag", () => {
    expect(beginn("2026-05-11")).toEqual({ year: 2026, month: 4 });
    expect(beginn("2026-05-12")).toEqual({ year: 2026, month: 5 });
  });

  it("bis zum 10. Februar und vor dem Jahr: Januar", () => {
    expect(beginn("2026-02-10")).toEqual({ year: 2026, month: 1 });
    expect(beginn("2025-11-03")).toEqual({ year: 2026, month: 1 });
  });

  it("vierteljährlich am 02.09.2026: das 3. Quartal", () => {
    expect(beginn("2026-09-02", QUARTALE)).toEqual({ year: 2026, month: 43 });
  });

  it("im Jahr der Gründung frühestens der Zeitraum der Gründung", () => {
    expect(beginn("2026-06-20", MONATLICH, "2026-06-01")).toEqual({ year: 2026, month: 6 });
    expect(beginn("2026-09-02", MONATLICH, "2026-06-01")).toEqual({ year: 2026, month: 8 });
  });

  it("nach dem Termin für Dezember keiner mehr; der 10.01.2027 ist ein Sonntag", () => {
    expect(beginn("2027-01-11")).toEqual({ year: 2026, month: 12 });
    expect(beginn("2027-01-12")).toBeNull();
  });

  it("befreit: kein Zeitraum", () => {
    expect(beginn("2026-03-02", jahr(2026, [1, "keine"]))).toBeNull();
  });
});

describe("gespeicherter Beginn", () => {
  it("der erste Zeitraum des Jahres oder der Gründung heißt: das ganze Jahr, also ohne Angabe", () => {
    expect(fromMonthOfPeriod(MONATLICH, null, { year: 2026, month: 1 })).toBeNull();
    expect(fromMonthOfPeriod(MONATLICH, "2026-06-15", { year: 2026, month: 6 })).toBeNull();
    expect(fromMonthOfPeriod(QUARTALE, "2026-05-15", { year: 2026, month: 42 })).toBeNull();
  });
  it("sonst der erste Monat des Zeitraums", () => {
    expect(fromMonthOfPeriod(MONATLICH, null, { year: 2026, month: 6 })).toBe(6);
    expect(fromMonthOfPeriod(QUARTALE, null, { year: 2026, month: 43 })).toBe(7);
  });
  it("Auswahl: die Zeiträume ab der Gründung", () => {
    expect(dauerfristZeitraeume(QUARTALE, 2026, "2026-05-15").map((p) => p.month)).toEqual([42, 43, 44]);
  });
});

describe("Abgabeart und Termin der Sondervorauszahlung ab dem Beginn (#2788)", () => {
  it("monatlich ab Juni: mit dem Antrag, spätestens am 10.07.2026", () => {
    expect(sondervorauszahlungTermin(MONATLICH, 2026, "BY", null, 6)).toEqual({ zeitraum: { year: 2026, month: 6 }, datum: "2026-07-10" });
  });

  it("2027 ohne Beginn wieder am 10. Februar", () => {
    expect(sondervorauszahlungTermin(MONATLICH, 2027, "BY", null, null)?.datum).toBe("2027-02-10");
  });

  // § 47 Abs. 1 UStDV verlangt die Sondervorauszahlung bei monatlicher Abgabe; ab dem 3. Quartal gibt es hier keine mehr
  it("monatlich, ab Juli vierteljährlich, Beginn 3. Quartal: keine Sondervorauszahlung", () => {
    const wechsel = jahr(2026, [1, "monatlich"], [7, "vierteljaehrlich"]);
    expect(dauerfristFrequency(wechsel, 2026, null, 7)).toBe("vierteljaehrlich");
    expect(sondervorauszahlungTermin(wechsel, 2026, "BY", null, 7)).toBeNull();
    // Beginnt sie noch im Mai, ist ein Teil monatlich
    expect(dauerfristFrequency(wechsel, 2026, null, 5)).toBe("monatlich");
    expect(sondervorauszahlungTermin(wechsel, 2026, "BY", null, 5)?.datum).toBe("2026-06-10");
  });

  it("im Jahr der Gründung zählt der spätere von beiden", () => {
    expect(sondervorauszahlungTermin(MONATLICH, 2026, "BY", "2026-06-15", 8)?.datum).toBe("2026-09-10");
    expect(sondervorauszahlungTermin(MONATLICH, 2026, "BY", "2026-06-15", 3)?.datum).toBe("2026-07-10");
  });
});

describe("Für welches Jahr eine Zahlung der Sondervorauszahlung zählt", () => {
  const gezahlt = (fromMonth: number | null, zahlungen: [number, number][], foundedOn: string | null = null) => [
    ...gezahlteSondervorauszahlungen({
      zahlungen: new Map(zahlungen),
      dauerfrist: [{ year: 2026, active: true, sondervorauszahlung: 240_000, fromMonth }],
      frequencies: [{ year: 2024, fromMonth: 1, frequency: "monatlich" }],
      bundesland: "BY",
      foundedOn,
    }),
  ];

  it("sonst das Jahr der Zahlung, auch bei einem Beginn im Lauf des Jahres", () => {
    expect(
      gezahlt(null, [
        [2026, 240_000],
        [2027, 240_000],
      ]),
    ).toEqual([2026, 2027]);
    expect(gezahlt(null, [[2027, 240_000]])).toEqual([2027]);
    // Beginn November: fällig am 10.12.2026, noch im selben Jahr
    expect(gezahlt(11, [[2027, 240_000]])).toEqual([2027]);
  });

  it("Beginn oder Gründung im Dezember, fällig am 11.01.2027: eine Zahlung 2027 deckt zuerst 2026", () => {
    expect(gezahlt(12, [[2027, 240_000]])).toEqual([2026]);
    expect(gezahlt(null, [[2027, 240_000]], "2026-12-01")).toEqual([2026]);
    // Beide Jahre im Januar und Februar gezahlt
    expect(gezahlt(12, [[2027, 480_000]])).toEqual([2026, 2027]);
  });

  it("schon im Dezember ganz oder zum Teil gezahlt: nur der offene Rest kommt aus dem Folgejahr", () => {
    expect(
      gezahlt(12, [
        [2026, 240_000],
        [2027, 240_000],
      ]),
    ).toEqual([2026, 2027]);
    expect(
      gezahlt(12, [
        [2026, 100_000],
        [2027, 140_000],
      ]),
    ).toEqual([2026]);
    expect(
      gezahlt(12, [
        [2026, 100_000],
        [2027, 380_000],
      ]),
    ).toEqual([2026, 2027]);
  });
});
