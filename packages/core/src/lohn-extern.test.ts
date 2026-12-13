import { describe, expect, it } from "vitest";
import { euerAusZeilen } from "./journal-euer.ts";
import { kennzahlenAusJournal } from "./journal-kennzahlen.ts";
import { lohnStornoBuchung } from "./lohn-buchung.ts";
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
      "Brutto minus Steuern und Anteil des Beschäftigten zur Sozialversicherung ergibt 2.247,03 €, die Auszahlung ist 2.000,00 €. Einen Sachbezug für den Dienstwagen trägst du im eigenen Feld ein; andere Abzüge oder Zuschläge nach dem Netto, etwa Vorschüsse oder ein Zuschuss zur Krankenversicherung, bucht Haben noch nicht.",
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

/*
 * Sachbezug Dienstwagen und steuerfreier Fahrtkostenzuschuss (#3052), erfundene Beträge wie im Issue: Der
 * Gesellschafter-Geschäftsführer bekommt 3.000 € Barlohn und den Dienstwagen (Sachbezug 507,50 €, im Brutto enthalten und
 * nach dem Netto abgezogen). Die Umsatzsteuer ist aus dem Sachbezug herausgerechnet: 507,50 € × 19/119 = 81,03 €.
 */
const DIENSTWAGEN: ExterneLohnabrechnung = {
  art: "ggf",
  brutto: 3507_50,
  sachbezugKfz: 507_50,
  fahrtkostenzuschuss: 0,
  lohnsteuer: 700_00,
  soli: 0,
  kirchensteuer: 0,
  svArbeitnehmer: 0,
  svArbeitgeber: 0,
  pauschsteuer: 0,
  auszahlung: 2300_00,
};

/** Angestellter mit Dienstwagen und Jobticket-Zuschuss (§ 3 Nr. 15 EStG); der Zuschuss wird mit dem Lohn ausgezahlt */
const MIT_JOBTICKET: ExterneLohnabrechnung = {
  ...ANGESTELLT,
  brutto: 3250_00 + 300_00 + 49_00,
  sachbezugKfz: 300_00,
  fahrtkostenzuschuss: 49_00,
  auszahlung: 2247_03 + 49_00,
};

const mitSchluessel = (lines: PostingLine[]) => lines.map((l) => [l.account, l.debit, l.credit, l.taxCode]);

function mitSachbezug(a: ExterneLohnabrechnung, kr: "SKR03" | "SKR04", kleinunternehmer = false, rf: "gmbh" | "einzelunternehmen" = "gmbh") {
  const r = externeLohnBuchung(a, kr, rf, kleinunternehmer);
  if (!r.ok) throw new Error(r.meldung);
  return r.lines;
}

describe("Sachbezug Dienstwagen und Fahrtkostenzuschuss (#3052)", () => {
  it("SKR03: Barlohn auf 4124, Sachbezug auf 4153 an 8611 mit Umsatzsteuer, Auszahlung ohne den Sachbezug", () => {
    expect(mitSchluessel(mitSachbezug(DIENSTWAGEN, "SKR03"))).toEqual([
      ["4124", 3000_00, 0, null],
      ["4153", 507_50, 0, null],
      ["1740", 0, 2300_00, null],
      ["1741", 0, 700_00, null],
      ["8611", 0, 426_47, "USt19"],
      ["1776", 0, 81_03, "USt19"],
    ]);
  });

  it("SKR04: 6024 und 6073 an 4947 und 3806", () => {
    expect(mitSchluessel(mitSachbezug(DIENSTWAGEN, "SKR04"))).toEqual([
      ["6024", 3000_00, 0, null],
      ["6073", 507_50, 0, null],
      ["3720", 0, 2300_00, null],
      ["3730", 0, 700_00, null],
      ["4947", 0, 426_47, "USt19"],
      ["3806", 0, 81_03, "USt19"],
    ]);
  });

  it("Angestellter: Sachzuwendungen an Arbeitnehmer, Zuschuss auf Fahrtkostenerstattung, Gehaltskonto nur mit dem Rest", () => {
    expect(zeilen(mitSachbezug(MIT_JOBTICKET, "SKR03"))).toEqual([
      ["4120", 3250_00, 0],
      ["4152", 300_00, 0],
      ["4175", 49_00, 0],
      ["4130", 690_40, 0],
      ["1740", 0, 2296_03],
      ["1741", 0, 352_16],
      ["1742", 0, 1341_21],
      ["8611", 0, 252_10],
      ["1776", 0, 47_90],
    ]);
    expect(zeilen(mitSachbezug(MIT_JOBTICKET, "SKR04")).map(([konto]) => konto)).toEqual([
      "6020",
      "6072",
      "6090",
      "6110",
      "3720",
      "3730",
      "3740",
      "4947",
      "3806",
    ]);
  });

  it("nur ein Zuschuss: keine Umsatzsteuer, die Auszahlung ist das Netto", () => {
    const a = { ...ANGESTELLT, brutto: 3299_00, fahrtkostenzuschuss: 49_00, auszahlung: 2296_03 };
    expect(externeAbrechnungProbleme(a)).toEqual([]);
    expect(zeilen(mitSachbezug(a, "SKR03"))).toEqual([
      ["4120", 3250_00, 0],
      ["4175", 49_00, 0],
      ["4130", 690_40, 0],
      ["1740", 0, 2296_03],
      ["1741", 0, 352_16],
      ["1742", 0, 1341_21],
    ]);
  });

  it("als Kleinunternehmer ohne Umsatzsteuer auf 8614 bzw. 4949 (§ 19 Abs. 1 UStG)", () => {
    expect(mitSchluessel(mitSachbezug(DIENSTWAGEN, "SKR03", true)).slice(-1)).toEqual([["8614", 0, 507_50, null]]);
    expect(mitSchluessel(mitSachbezug(DIENSTWAGEN, "SKR04", true)).slice(-1)).toEqual([["4949", 0, 507_50, null]]);
  });

  it("Voranmeldung: Bemessung und Steuer in Kz 81, bei Ist wie bei Soll im Monat des Lohns; der Storno nimmt beides zurück", () => {
    for (const kr of ["SKR03", "SKR04"] as const) {
      const lines = mitSachbezug(DIENSTWAGEN, kr);
      for (const versteuerung of ["soll", "ist"] as const) {
        const k = kennzahlenAusJournal(kr, versteuerung, [lines]);
        expect([k.kz81, k.tax81, k.kz66]).toEqual([426_47, 81_03, 0]);
        const zurueck = kennzahlenAusJournal(kr, versteuerung, [lines, lohnStornoBuchung(lines)]);
        expect([zurueck.kz81, zurueck.tax81]).toEqual([0, 0]);
      }
    }
  });

  it("Storno: dieselben Zeilen mit Soll und Haben getauscht, samt Steuerschlüssel", () => {
    const lines = mitSachbezug(DIENSTWAGEN, "SKR03");
    expect(mitSchluessel(lohnStornoBuchung(lines))).toEqual(mitSchluessel(lines).map(([konto, soll, haben, schluessel]) => [konto, haben, soll, schluessel]));
  });

  it("EÜR: Sachbezug als Personalaufwand und steuerpflichtige Einnahme mit Umsatzsteuer, der Zuschuss als Personalaufwand", () => {
    const summe = euerAusZeilen("SKR03", mitSachbezug(MIT_JOBTICKET, "SKR03", false, "einzelunternehmen"));
    expect(summe.zeilen).toEqual({ personal: 300_00, einnahmenSteuerpflichtig: 252_10, vereinnahmteUst: 47_90 });
    const ku = euerAusZeilen("SKR04", mitSachbezug(MIT_JOBTICKET, "SKR04", true, "einzelunternehmen"), "sonst", undefined, true);
    expect(ku.zeilen).toEqual({ personal: 300_00, einnahmenKleinunternehmer: 300_00 });
  });

  it("prüft: Auszahlung ist Netto minus Sachbezug; Sachbezug und Zuschuss höchstens das Brutto, der Sachbezug höchstens das Netto", () => {
    expect(externeAbrechnungProbleme(DIENSTWAGEN)).toEqual([]);
    expect(externeAbrechnungProbleme({ ...DIENSTWAGEN, auszahlung: 2807_50 })).toEqual([
      "Brutto minus Steuern, Anteil des Beschäftigten zur Sozialversicherung und Sachbezug Dienstwagen ergibt 2.300,00 €, die Auszahlung ist 2.807,50 €. Andere Abzüge oder Zuschläge nach dem Netto, etwa Vorschüsse oder ein Zuschuss zur Krankenversicherung, bucht Haben noch nicht.",
    ]);
    expect(externeAbrechnungProbleme({ ...DIENSTWAGEN, fahrtkostenzuschuss: 3000_01 })).toEqual([
      "Sachbezug Dienstwagen und Fahrtkostenzuschuss sind Teil des Bruttos und können zusammen nicht höher sein.",
    ]);
    expect(externeAbrechnungProbleme({ ...DIENSTWAGEN, lohnsteuer: 3200_00, auszahlung: 0 })).toEqual([
      "Der Sachbezug Dienstwagen ist höher als das Netto; eine solche Abrechnung bucht Haben nicht.",
    ]);
    expect(externeAbrechnungProbleme({ ...DIENSTWAGEN, sachbezugKfz: -1 })).toEqual(["Die Beträge müssen ganze Cent und nicht negativ sein."]);
    expect(externeLohnBuchung({ ...DIENSTWAGEN, auszahlung: 2807_50 }, "SKR03", "gmbh").ok).toBe(false);
  });
});
