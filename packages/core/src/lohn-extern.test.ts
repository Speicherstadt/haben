import { describe, expect, it } from "vitest";
import { type ExterneLohnabrechnung, externeAbrechnungProbleme, externeLohnBuchung, externesNetto } from "./lohn-extern.ts";
import type { PostingLine } from "./posting.ts";

/*
 * Extern abgerechneter Lohn (#2159), mit erfundenen Beträgen; Konten aus dem DATEV-Kontenrahmen 2026 wie in
 * lohn-buchung.test.ts.
 */

const ANGESTELLT: ExterneLohnabrechnung = {
  art: "beschaeftigt",
  brutto: 3250_00,
  lohnsteuer: 352_16,
  soli: 0,
  kirchensteuer: 0,
  svArbeitnehmer: 650_81,
  svArbeitgeber: 690_40,
  pauschsteuer: 0,
  auszahlung: 2247_03,
};

/** Gesellschafter-Geschäftsführer ohne Sozialversicherung mit einer Tantieme als sonstigem Bezug, Steuerklasse VI */
const TANTIEME: ExterneLohnabrechnung = {
  art: "ggf",
  brutto: 20000_00,
  lohnsteuer: 7514_00,
  soli: 413_27,
  kirchensteuer: 0,
  svArbeitnehmer: 0,
  svArbeitgeber: 0,
  pauschsteuer: 0,
  auszahlung: 12072_73,
};

const MINIJOB: ExterneLohnabrechnung = {
  art: "minijob",
  brutto: 556_00,
  lohnsteuer: 0,
  soli: 0,
  kirchensteuer: 0,
  svArbeitnehmer: 20_02,
  svArbeitgeber: 170_28,
  pauschsteuer: 11_12,
  auszahlung: 535_98,
};

const zeilen = (lines: PostingLine[]) => lines.map((l) => [l.account, l.debit, l.credit]);

function buchung(a: ExterneLohnabrechnung, kr: "SKR03" | "SKR04", rf: "gmbh" | "einzelunternehmen" = "gmbh") {
  const r = externeLohnBuchung(a, kr, rf);
  if (!r.ok) throw new Error(r.meldung);
  return zeilen(r.lines);
}

describe("externe Lohnabrechnung buchen", () => {
  it("SKR03: Angestellter, Aufwand und Arbeitgeberanteil an Auszahlung, Lohnsteuer und Beiträge", () => {
    expect(buchung(ANGESTELLT, "SKR03")).toEqual([
      ["4120", 3250_00, 0],
      ["4130", 690_40, 0],
      ["1740", 0, 2247_03],
      ["1741", 0, 352_16],
      ["1742", 0, 1341_21],
    ]);
  });

  it("SKR04: Angestellter auf 6020, 6110 und 3720 bis 3740", () => {
    expect(buchung(ANGESTELLT, "SKR04")).toEqual([
      ["6020", 3250_00, 0],
      ["6110", 690_40, 0],
      ["3720", 0, 2247_03],
      ["3730", 0, 352_16],
      ["3740", 0, 1341_21],
    ]);
  });

  it("Tantieme des Gesellschafter-Geschäftsführers: Geschäftsführergehalt an Auszahlung und Lohnsteuer mit Soli", () => {
    expect(buchung(TANTIEME, "SKR03")).toEqual([
      ["4124", 20000_00, 0],
      ["1740", 0, 12072_73],
      ["1741", 0, 7927_27],
    ]);
    expect(buchung(TANTIEME, "SKR04")).toEqual([
      ["6024", 20000_00, 0],
      ["3720", 0, 12072_73],
      ["3730", 0, 7927_27],
    ]);
  });

  it("Minijob: Pauschsteuer auf ihrem Konto und mit den Beiträgen an die Minijob-Zentrale", () => {
    expect(buchung(MINIJOB, "SKR03", "einzelunternehmen")).toEqual([
      ["4195", 556_00, 0],
      ["4144", 159_16, 0],
      ["4194", 11_12, 0],
      ["1740", 0, 535_98],
      ["1742", 0, 190_30],
    ]);
    expect(buchung(MINIJOB, "SKR04", "einzelunternehmen")).toEqual([
      ["6035", 556_00, 0],
      ["6171", 159_16, 0],
      ["6036", 11_12, 0],
      ["3720", 0, 535_98],
      ["3740", 0, 190_30],
    ]);
  });

  it("Soll gleich Haben in jeder Buchung", () => {
    for (const a of [ANGESTELLT, TANTIEME, MINIJOB]) {
      for (const kr of ["SKR03", "SKR04"] as const) {
        const lines = buchung(a, kr, a.art === "ggf" ? "gmbh" : "einzelunternehmen");
        expect(lines.reduce((s, [, d]) => s + Number(d), 0)).toBe(lines.reduce((s, [, , c]) => s + Number(c), 0));
      }
    }
  });
});

describe("externe Lohnabrechnung prüfen", () => {
  it("Netto ist Brutto minus Steuern und Anteil des Beschäftigten", () => {
    expect(externesNetto(ANGESTELLT)).toBe(2247_03);
    expect(externeAbrechnungProbleme(ANGESTELLT)).toEqual([]);
  });

  it("Auszahlung, die nicht zum Netto passt, nennt beide Beträge und bucht nicht", () => {
    const a = { ...ANGESTELLT, auszahlung: 2000_00 };
    expect(externeAbrechnungProbleme(a)).toEqual([
      "Brutto minus Steuern und Anteil des Beschäftigten zur Sozialversicherung ergibt 2.247,03 €, die Auszahlung ist 2.000,00 €. Abzüge oder Zuschläge nach dem Netto, etwa Sachbezüge, Vorschüsse oder ein Zuschuss zur Krankenversicherung, bucht Haben noch nicht.",
    ]);
    expect(externeLohnBuchung(a, "SKR03", "gmbh").ok).toBe(false);
  });

  it("Abzüge über dem Brutto, fehlendes Brutto und halbe Cent", () => {
    expect(externeAbrechnungProbleme({ ...ANGESTELLT, lohnsteuer: 3000_00 })).toEqual([
      "Steuern und Anteil des Beschäftigten zur Sozialversicherung sind zusammen höher als das Brutto.",
    ]);
    expect(externeAbrechnungProbleme({ ...ANGESTELLT, brutto: 0, lohnsteuer: 0, svArbeitnehmer: 0, auszahlung: 0 })).toEqual(["Das Brutto fehlt."]);
    expect(externeAbrechnungProbleme({ ...ANGESTELLT, soli: 0.5 })).toEqual(["Die Beträge müssen ganze Cent und nicht negativ sein."]);
    expect(externeAbrechnungProbleme({ ...ANGESTELLT, svArbeitgeber: -1 })).toEqual(["Die Beträge müssen ganze Cent und nicht negativ sein."]);
  });

  it("Pauschsteuer über dem Aufwand des Arbeitgebers: klare Meldung statt „nur im Minijob“", () => {
    const meldung = "Die Pauschsteuer ist Teil des Aufwands des Arbeitgebers und kann nicht höher sein.";
    expect(externeAbrechnungProbleme({ ...MINIJOB, svArbeitgeber: 10_00, pauschsteuer: 11_12 })).toEqual([meldung]);
    expect(externeLohnBuchung({ ...MINIJOB, svArbeitgeber: 10_00, pauschsteuer: 11_12 }, "SKR04", "gmbh")).toEqual({ ok: false, meldung });
  });

  it("wie die eigene Abrechnung: Pauschsteuer nur im Minijob, Gesellschafter-Geschäftsführer nur in GmbH und UG", () => {
    const pauschsteuer = externeLohnBuchung({ ...ANGESTELLT, svArbeitgeber: 714_91, pauschsteuer: 11_12 }, "SKR03", "gmbh");
    expect(pauschsteuer).toEqual({ ok: false, meldung: "Eine Pauschsteuer gibt es nur im Minijob." });
    const ggf = externeLohnBuchung(TANTIEME, "SKR03", "einzelunternehmen");
    expect(ggf.ok).toBe(false);
  });
});
