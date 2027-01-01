import { describe, expect, it } from "vitest";
import { ASSET_ACCOUNTS } from "./afa.ts";
import { ebilanzPosition } from "./ebilanz.ts";
import { postenForSaldo, postenOf } from "./hgb.ts";
import { euerZuordnung } from "./journal-euer.ts";
import { lohnabrechnung, type LohnStammdaten } from "./lohnabrechnung/index.ts";
import { LOHN_KONTEN, LOHN_SACHBEZUG_KONTEN, lohnBuchung, lohnStornoBuchung, type LohnBuchungsAbrechnung, type LohnSachbezug } from "./lohn-buchung.ts";
import { ledgerManagedAccounts, manualPostingIssues } from "./manual.ts";
import { PAUSCHALE_KONTEN } from "./pauschalen.ts";
import { ACCOUNTS, EXPENSE_CATEGORIES, type Kontenrahmen, type PostingLine } from "./posting.ts";
import { carriesForward } from "./vortrag.ts";

/*
 * Buchung einer festgeschriebenen Lohnabrechnung (docs/lohn-buchung.md). Konten aus dem DATEV-Kontenrahmen 2026
 * (SKR03 Art.-Nr. 11174, SKR04 Art.-Nr. 11175). Die Beträge kommen aus lohnabrechnung(); die Lohnsteuer des
 * Geschäftsführers (1.289,33 €) ist die des BMF-Steuerrechners (lohnabrechnung.test.ts).
 */

const GGF: LohnStammdaten = {
  art: "ggf",
  monatsgehalt: 6000_00,
  eintritt: "2024-01-01",
  austritt: null,
  steuerklasse: 1,
  faktor: 1000,
  kinderfreibetraege: 0,
  konfession: "ev",
  kv: { art: "gesetzlich", zusatzbeitrag: 290 },
  pflege: { kinderlosenzuschlag: true, kinderUnter25: 0 },
  umlagen: { u1: null, u2: 0 },
  minijob: { rvBefreit: false, pauschsteuer: true },
};
const MINIJOB: LohnStammdaten = { ...GGF, art: "minijob", monatsgehalt: 603_00, konfession: null, umlagen: { u1: 80, u2: 22 } };
// Festgeschriebene Abrechnung aus dem Altbestand für die Nachbuchung.
const BESTAND: LohnBuchungsAbrechnung = {
  art: "beschaeftigt",
  brutto: 4000_00,
  lohnsteuer: 539_83,
  soli: 0,
  kirchensteuer: 0,
  svArbeitnehmer: 820_00,
  svArbeitgeber: 937_60,
  pauschsteuer: 0,
  netto: 2640_17,
  auszahlung: 2640_17,
};

function abrechnung(stammdaten: LohnStammdaten): LohnBuchungsAbrechnung {
  const r = lohnabrechnung({ jahr: 2026, monat: 10, geburtsdatum: "1980-04-12", bundesland: "HB", stammdaten });
  if (!r.ok) throw new Error(r.meldung);
  return {
    art: stammdaten.art,
    brutto: r.brutto,
    lohnsteuer: r.lohnsteuer,
    soli: r.soli,
    kirchensteuer: r.kirchensteuer,
    svArbeitnehmer: r.sv.arbeitnehmer,
    svArbeitgeber: r.sv.arbeitgeber,
    pauschsteuer: r.sv.pauschsteuer,
    netto: r.netto,
    auszahlung: r.auszahlung,
  };
}

const zeilen = (lines: PostingLine[]) => lines.map((l) => [l.account, l.debit, l.credit]);

function buche(a: LohnBuchungsAbrechnung, kontenrahmen: Kontenrahmen, rechtsform: "gmbh" | "einzelunternehmen" = "gmbh") {
  const r = lohnBuchung(a, kontenrahmen, rechtsform);
  if (!r.ok) throw new Error(r.meldung);
  return r.lines;
}

describe("Lohnbuchung je Abrechnung", () => {
  it("SKR03: Gesellschafter-Geschäftsführer, Aufwand brutto an Auszahlung und Lohnsteuer, Soli, Kirchensteuer", () => {
    expect(zeilen(buche(abrechnung(GGF), "SKR03"))).toEqual([
      ["4124", 6000_00, 0],
      ["1740", 0, 4594_64],
      ["1741", 0, 1289_33 + 116_03],
    ]);
  });

  it("SKR04: Gesellschafter-Geschäftsführer", () => {
    expect(zeilen(buche(abrechnung(GGF), "SKR04"))).toEqual([
      ["6024", 6000_00, 0],
      ["3720", 0, 4594_64],
      ["3730", 0, 1289_33 + 116_03],
    ]);
  });

  it("SKR04: Lohnsteuer auf 3730, nie auf SKR03 3730 Erhaltene Skonti", () => {
    expect(LOHN_KONTEN.SKR04.verbLohnsteuer).toBe("3730");
    expect(LOHN_KONTEN.SKR03.verbLohnsteuer).toBe("1741");
    expect(ACCOUNTS.SKR03.skontiErhalten).toBe("3730");
    for (const kr of ["SKR03", "SKR04"] as const) {
      expect(buche(abrechnung(GGF), kr).some((l) => l.account === ACCOUNTS[kr].skontiErhalten)).toBe(false);
    }
  });

  it("SKR03: Beschäftigter mit SV, Arbeitgeberanteile und Umlagen als gesetzliche soziale Aufwendungen", () => {
    const a = BESTAND;
    expect(zeilen(buche(a, "SKR03"))).toEqual([
      ["4120", 4000_00, 0],
      ["4130", 937_60, 0],
      ["1740", 0, 2640_17],
      ["1741", 0, 539_83],
      ["1742", 0, 820_00 + 937_60],
    ]);
  });

  it("SKR04: Beschäftigter, auch im Einzelunternehmen", () => {
    expect(zeilen(buche(BESTAND, "SKR04", "einzelunternehmen"))).toEqual([
      ["6020", 4000_00, 0],
      ["6110", 937_60, 0],
      ["3720", 0, 2640_17],
      ["3730", 0, 539_83],
      ["3740", 0, 820_00 + 937_60],
    ]);
  });

  it("SKR03: Minijob mit eigenen Konten, Pauschsteuer an die Minijob-Zentrale (§ 40a Abs. 6 EStG)", () => {
    const a = abrechnung(MINIJOB);
    expect(a.pauschsteuer).toBe(12_06);
    expect(zeilen(buche(a, "SKR03"))).toEqual([
      ["4195", 603_00, 0],
      ["4144", 187_95 - 12_06, 0],
      ["4194", 12_06, 0],
      ["1740", 0, 581_29],
      ["1742", 0, 21_71 + 187_95],
    ]);
  });

  it("SKR04: Minijob", () => {
    expect(zeilen(buche(abrechnung(MINIJOB), "SKR04", "einzelunternehmen"))).toEqual([
      ["6035", 603_00, 0],
      ["6171", 187_95 - 12_06, 0],
      ["6036", 12_06, 0],
      ["3720", 0, 581_29],
      ["3740", 0, 21_71 + 187_95],
    ]);
  });

  it.each(["SKR03", "SKR04"] as const)("%s: jede Buchung ist ausgeglichen und ohne Steuerschlüssel", (kr) => {
    for (const a of [abrechnung(GGF), abrechnung(MINIJOB), BESTAND]) {
      const lines = buche(a, kr);
      expect(lines.reduce((sum, l) => sum + l.debit - l.credit, 0)).toBe(0);
      expect(lines.every((l) => l.taxCode === null)).toBe(true);
    }
  });

  it("Storno: dieselben Zeilen mit getauschten Seiten", () => {
    const lines = buche(BESTAND, "SKR04");
    const storno = lohnStornoBuchung(lines);
    expect(zeilen(storno)).toEqual(lines.map((l) => [l.account, l.credit, l.debit]));
  });

  it("Einzelunternehmen: keinen Gesellschafter-Geschäftsführer buchen (es gibt keinen)", () => {
    const r = lohnBuchung(abrechnung(GGF), "SKR03", "einzelunternehmen");
    expect(r).toEqual({ ok: false, meldung: expect.stringMatching(/Gesellschafter-Geschäftsführer.*GmbH und UG/) });
  });

  it("Zuschuss zur privaten Krankenversicherung (Auszahlung über Netto) ist nicht unterstützt", () => {
    const a = { ...BESTAND, auszahlung: BESTAND.netto + 100_00 };
    expect(lohnBuchung(a, "SKR03", "gmbh")).toEqual({ ok: false, meldung: expect.stringMatching(/nicht unterstützt/) });
  });

  it("lehnt Abrechnungen ab, deren Summen nicht aufgehen", () => {
    const a = BESTAND;
    expect(lohnBuchung({ ...a, netto: a.netto + 1 }, "SKR03", "gmbh").ok).toBe(false);
    expect(lohnBuchung({ ...a, pauschsteuer: 5_00 }, "SKR03", "gmbh").ok).toBe(false);
    expect(lohnBuchung({ ...a, lohnsteuer: -1 }, "SKR03", "gmbh").ok).toBe(false);
  });
});

describe("Lohnbuchung mit Dienstwagen aus der eigenen Abrechnung (#2293)", () => {
  // 5.500 € Barlohn und 1 % von 50.000 € Listenpreis: 500 € Sachbezug, Lohnsteuer und Kirchensteuer wie für 6.000 €
  // (lohnabrechnung.test.ts). Umsatzsteuer aus dem Bruttowert: 500 € × 19/119 = 79,83 €, Erlös 420,17 €
  // (Abschnitt 15.23 Abs. 11 UStAE: lohnsteuerliche Werte als Bruttowerte, kein Abschlag von 20 %)
  const MIT_WAGEN: LohnStammdaten = {
    ...GGF,
    monatsgehalt: 5500_00,
    dienstwagen: { listenpreis: 50_000_00, antrieb: "verbrenner", entfernungKm: 0, ab: "2024-01-01", bis: null },
  };
  const mitSteuerschluessel = (lines: PostingLine[]) => lines.map((l) => [l.account, l.debit, l.credit, l.taxCode]);

  function sachbezug(kleinunternehmer = false): LohnSachbezug {
    const r = lohnabrechnung({ jahr: 2026, monat: 10, geburtsdatum: "1980-04-12", bundesland: "HB", stammdaten: MIT_WAGEN });
    if (!r.ok) throw new Error(r.meldung);
    return { sachbezugKfz: r.sachbezugKfz, fahrtkostenzuschuss: 0, kleinunternehmer };
  }

  function bucheMitWagen(kontenrahmen: Kontenrahmen, kleinunternehmer = false) {
    const r = lohnBuchung(abrechnung(MIT_WAGEN), kontenrahmen, "gmbh", sachbezug(kleinunternehmer));
    if (!r.ok) throw new Error(r.meldung);
    return r.lines;
  }

  it("SKR03: Barlohn auf 4124, Sachbezug auf 4153, Erlös auf 8611 mit herausgerechneter Umsatzsteuer", () => {
    expect(mitSteuerschluessel(bucheMitWagen("SKR03"))).toEqual([
      ["4124", 5500_00, 0, null],
      ["4153", 500_00, 0, null],
      ["1740", 0, 4094_64, null],
      ["1741", 0, 1289_33 + 116_03, null],
      ["8611", 0, 420_17, "USt19"],
      ["1776", 0, 79_83, "USt19"],
    ]);
  });

  it("SKR04: Barlohn auf 6024, Sachbezug auf 6073, Erlös auf 4947", () => {
    expect(mitSteuerschluessel(bucheMitWagen("SKR04"))).toEqual([
      ["6024", 5500_00, 0, null],
      ["6073", 500_00, 0, null],
      ["3720", 0, 4094_64, null],
      ["3730", 0, 1289_33 + 116_03, null],
      ["4947", 0, 420_17, "USt19"],
      ["3806", 0, 79_83, "USt19"],
    ]);
  });

  it.each([
    ["SKR03", "8614"],
    ["SKR04", "4949"],
  ] as const)("%s als Kleinunternehmer: der ganze Sachbezug ohne Umsatzsteuer auf %s", (kr, konto) => {
    const lines = bucheMitWagen(kr, true);
    expect(mitSteuerschluessel(lines).at(-1)).toEqual([konto, 0, 500_00, null]);
    expect(lines.every((l) => l.taxCode === null)).toBe(true);
  });

  it.each(["SKR03", "SKR04"] as const)("%s: ausgeglichen, mit und ohne Umsatzsteuer", (kr) => {
    for (const kleinunternehmer of [false, true]) {
      expect(bucheMitWagen(kr, kleinunternehmer).reduce((sum, l) => sum + l.debit - l.credit, 0)).toBe(0);
    }
  });

  it("Storno: getauschte Seiten, der Steuerschlüssel bleibt, damit die Umsatzsteuer aus der Voranmeldung wieder herausgeht", () => {
    const lines = bucheMitWagen("SKR03");
    expect(mitSteuerschluessel(lohnStornoBuchung(lines))).toEqual(lines.map((l) => [l.account, l.credit, l.debit, l.taxCode]));
  });

  it("lehnt ab, wenn der Sachbezug fehlt oder nicht vom Netto abgezogen ist, und nennt den Grund", () => {
    const a = abrechnung(MIT_WAGEN);
    const grund = { ok: false, meldung: expect.stringMatching(/Netto abzüglich des Sachbezugs Dienstwagen/) };
    expect(lohnBuchung(a, "SKR03", "gmbh")).toEqual(grund);
    expect(lohnBuchung({ ...a, auszahlung: a.netto }, "SKR03", "gmbh", sachbezug())).toEqual(grund);
  });

  it("lehnt einen Sachbezug über dem Brutto ab", () => {
    const sb = { ...sachbezug(), sachbezugKfz: 6000_01 };
    expect(lohnBuchung(abrechnung(MIT_WAGEN), "SKR03", "gmbh", sb)).toEqual({ ok: false, meldung: expect.stringMatching(/nicht höher/) });
  });
});

describe("Lohnbuchung mit Sachbezug und Fahrtkostenzuschuss für Beschäftigte ohne Gesellschafter-Geschäftsführer (#3052)", () => {
  // Von Hand gerechnet aus BESTAND (4.000,00 € Brutto, 2.640,17 € Netto): Im Brutto stecken 357,00 € Sachbezug Dienstwagen
  // und 49,00 € steuerfreier Fahrtkostenzuschuss. Gehalt 4.000,00 − 357,00 − 49,00 = 3.594,00 €, Auszahlung
  // 2.640,17 − 357,00 = 2.283,17 €, Umsatzsteuer aus dem Bruttowert 357,00 × 19/119 = 57,00 €, Erlös 300,00 €.
  // Konten nach dem DATEV-Kontenrahmen 2026: SKR03 4152 / SKR04 6072 „Sachzuwendungen und Dienstleistungen an
  // Arbeitnehmer“ (nicht 4153 / 6073 „an Gesellschafter-Geschäftsführer“), 4175 / 6090 „Fahrtkostenerstattung
  // Wohnung/Arbeitsstätte“
  const a: LohnBuchungsAbrechnung = { ...BESTAND, auszahlung: 2283_17 };
  const sb: LohnSachbezug = { sachbezugKfz: 357_00, fahrtkostenzuschuss: 49_00, kleinunternehmer: false };

  it.each([
    ["SKR03", ["4120", "4152", "4175", "4130", "1740", "1741", "1742", "8611", "1776"]],
    ["SKR04", ["6020", "6072", "6090", "6110", "3720", "3730", "3740", "4947", "3806"]],
  ] as const)("%s: Sachbezug auf dem Konto für Arbeitnehmer, der Zuschuss auf der Fahrtkostenerstattung, beides nicht im Gehalt", (kr, k) => {
    const r = lohnBuchung(a, kr, "gmbh", sb);
    if (!r.ok) throw new Error(r.meldung);
    expect(r.lines.map((l) => [l.account, l.debit, l.credit, l.taxCode])).toEqual([
      [k[0], 3594_00, 0, null],
      [k[1], 357_00, 0, null],
      [k[2], 49_00, 0, null],
      [k[3], 937_60, 0, null],
      [k[4], 0, 2283_17, null],
      [k[5], 0, 539_83, null],
      [k[6], 0, 820_00 + 937_60, null],
      [k[7], 0, 300_00, "USt19"],
      [k[8], 0, 57_00, "USt19"],
    ]);
  });
});

describe("Lohnkonten im Kontenrahmen", () => {
  /** Alle anderen Konten, die Haben bebucht */
  function andereKonten(kr: Kontenrahmen): Set<string> {
    const flat = (value: unknown): string[] => (typeof value === "string" ? [value] : Object.values(value as object).flatMap(flat));
    return new Set([
      ...flat(ACCOUNTS[kr]),
      ...Object.values(EXPENSE_CATEGORIES).map((c) => c[kr]),
      ...flat(ASSET_ACCOUNTS[kr]),
      ...Object.values(PAUSCHALE_KONTEN).map((p) => p[kr].konto),
    ]);
  }

  it.each(["SKR03", "SKR04"] as const)("%s: keine Kollision mit anderen Konten von Haben", (kr) => {
    const andere = andereKonten(kr);
    for (const konto of Object.values(LOHN_KONTEN[kr])) expect(andere.has(konto), konto).toBe(false);
    // Sachbezug und Fahrtkostenzuschuss (#3052) auf eigenen Konten, auch nicht auf denen der Lohnbuchung
    for (const konto of Object.values(LOHN_SACHBEZUG_KONTEN[kr])) {
      expect(andere.has(konto), konto).toBe(false);
      expect(Object.values(LOHN_KONTEN[kr]), konto).not.toContain(konto);
    }
  });

  it.each(["SKR03", "SKR04"] as const)("%s: Sachbezug und Zuschuss im Personalaufwand, der Erlös unter den sonstigen Erträgen (#3052)", (kr) => {
    const s = LOHN_SACHBEZUG_KONTEN[kr];
    for (const konto of [s.sachzuwendungen, s.sachzuwendungenGgf, s.fahrtkosten]) {
      expect(postenOf(kr, konto), konto).toBe("personalaufwand");
      expect(carriesForward(kr, konto), konto).toBe(false);
    }
    // DATEV-Kontenrahmen 2026, Spalte GuV: „Sonstige betriebliche Erträge“
    for (const konto of [s.kfz, s.kfzOhneUst]) {
      expect(postenOf(kr, konto), konto).toBe("sonstigeErtraege");
      expect(carriesForward(kr, konto), konto).toBe(false);
    }
  });

  it.each(["SKR03", "SKR04"] as const)("%s: Aufwand im Personalaufwand, Verbindlichkeiten unter den Verbindlichkeiten", (kr) => {
    const k = LOHN_KONTEN[kr];
    for (const konto of [k.gehaelter, k.ggf, k.minijob, k.minijobPauschsteuer, k.sozial, k.minijobSozial]) {
      expect(postenOf(kr, konto), konto).toBe("personalaufwand");
      expect(carriesForward(kr, konto), konto).toBe(false);
    }
    for (const konto of [k.verbLohn, k.verbLohnsteuer, k.verbSv]) {
      expect(postenForSaldo(kr, konto, -100), konto).toBe("passiva.C");
      // Überzahlt (Soll-Saldo): sonstiger Vermögensgegenstand (DATEV „Sonstige Verbindlichkeiten oder Sonstige Vermögensgegenstände“)
      expect(postenForSaldo(kr, konto, 100), konto).toBe("aktiva.B");
      expect(carriesForward(kr, konto), konto).toBe(true);
    }
  });

  it.each(["SKR03", "SKR04"] as const)("%s: E-Bilanz-Positionen der Lohnkonten", (kr) => {
    const k = LOHN_KONTEN[kr];
    const staff = "is.netIncome.regular.operatingTC.staff";
    expect(ebilanzPosition(kr, k.gehaelter, 100)).toBe(`${staff}.salaries.misc`);
    expect(ebilanzPosition(kr, k.ggf, 100)).toBe(`${staff}.salaries.managerPartner`);
    expect(ebilanzPosition(kr, k.minijob, 100)).toBe(`${staff}.salaries.minijobs`);
    expect(ebilanzPosition(kr, k.minijobPauschsteuer, 100)).toBe(`${staff}.salaries.minijobs`);
    expect(ebilanzPosition(kr, k.sozial, 100)).toBe(`${staff}.social.socExp.other`);
    expect(ebilanzPosition(kr, k.minijobSozial, 100)).toBe(`${staff}.social.socExp.other`);
    expect(ebilanzPosition(kr, k.verbLohn, -100)).toBe("bs.eqLiab.liab.other.employees");
    expect(ebilanzPosition(kr, k.verbLohn, 100)).toBe("bs.ass.currAss.receiv.other.employees");
    expect(ebilanzPosition(kr, k.verbLohnsteuer, -100)).toBe("bs.eqLiab.liab.other.theroffTax.otherTaxes");
    expect(ebilanzPosition(kr, k.verbLohnsteuer, 100)).toBe("bs.ass.currAss.receiv.other.otherTaxRec");
    expect(ebilanzPosition(kr, k.verbSv, -100)).toBe("bs.eqLiab.liab.other.thereoffSocSec");
    expect(ebilanzPosition(kr, k.verbSv, 100)).toBe("bs.ass.currAss.receiv.other.socInsur");
  });

  it.each(["SKR03", "SKR04"] as const)("%s: EÜR-Zeilen für Sachbezug und Fahrtkostenzuschuss (#3052)", (kr) => {
    const s = LOHN_SACHBEZUG_KONTEN[kr];
    for (const konto of [s.sachzuwendungen, s.sachzuwendungenGgf, s.fahrtkosten]) expect(euerZuordnung(kr, konto), konto).toBe("personal");
    expect(euerZuordnung(kr, s.kfz)).toBe("einnahmenSteuerpflichtig");
    expect(euerZuordnung(kr, s.kfzOhneUst)).toBe("einnahmenSteuerfrei");
    expect(euerZuordnung(kr, s.kfzOhneUst, "sonst", true)).toBe("einnahmenKleinunternehmer");
  });

  it.each(["SKR03", "SKR04"] as const)("%s: E-Bilanz-Positionen für Sachbezug und Fahrtkostenzuschuss (#3052)", (kr) => {
    const s = LOHN_SACHBEZUG_KONTEN[kr];
    const staff = "is.netIncome.regular.operatingTC.staff";
    // Mussfelder der Taxonomie 6.9 und 6.10: Sachbezüge im Personalaufwand, Sachbezug Kfz-Gestellung bei den sonstigen Erträgen
    expect(ebilanzPosition(kr, s.sachzuwendungen, 100)).toBe(`${staff}.salaries.inKind`);
    expect(ebilanzPosition(kr, s.sachzuwendungenGgf, 100)).toBe(`${staff}.salaries.inKind`);
    expect(ebilanzPosition(kr, s.fahrtkosten, 100)).toBe(`${staff}.salaries.misc`);
    const kfz = "is.netIncome.regular.operatingTC.otherOpRevenue.ownConsumption.nonCashBenefitsCompCar";
    expect(ebilanzPosition(kr, s.kfz, -100)).toBe(kfz);
    expect(ebilanzPosition(kr, s.kfzOhneUst, -100)).toBe(kfz);
  });
});

describe("Nebenbuch Lohn (manuelle Buchungen)", () => {
  it.each(["SKR03", "SKR04"] as const)("%s: alle Lohnkonten führt das Nebenbuch Lohn", (kr) => {
    const managed = ledgerManagedAccounts(kr);
    for (const konto of Object.values(LOHN_KONTEN[kr])) expect(managed.get(konto), konto).toBe("Lohn");
  });

  it.each(["SKR03", "SKR04"] as const)("%s: Konten für Sachbezug und Zuschuss bleiben frei bebuchbar (#3052)", (kr) => {
    const managed = ledgerManagedAccounts(kr);
    for (const konto of Object.values(LOHN_SACHBEZUG_KONTEN[kr])) expect(managed.get(konto), konto).toBeUndefined();
    // Etwa ein Gutschein an eine Beschäftigte gegen „Sonstige Verbindlichkeiten“ (SKR03 1700, SKR04 3500)
    const gutschein = manualPostingIssues(
      [
        { account: LOHN_SACHBEZUG_KONTEN[kr].sachzuwendungen, debit: 50_00, credit: 0 },
        { account: kr === "SKR03" ? "1700" : "3500", debit: 0, credit: 50_00 },
      ],
      kr,
      "gmbh",
    );
    expect(gutschein).toEqual([]);
  });

  it("SKR03: manuelle Umbuchung auf 4120 abgelehnt", () => {
    const issues = manualPostingIssues(
      [
        { account: "4120", debit: 100_00, credit: 0 },
        { account: "0730", debit: 0, credit: 100_00 },
      ],
      "SKR03",
      "gmbh",
    );
    expect(issues).toContain("Zeile 1: Konto 4120 führt das Nebenbuch Lohn");
  });

  it("SKR04: in der Eröffnung sind die Lohnverbindlichkeiten aus der bisherigen Buchhaltung erlaubt, der Aufwand nicht", () => {
    const eroeffnung = (account: string) =>
      manualPostingIssues(
        [
          { account: "9000", debit: 500_00, credit: 0 },
          { account, debit: 0, credit: 500_00 },
        ],
        "SKR04",
        "gmbh",
        "eroeffnung",
      );
    for (const konto of ["3720", "3730", "3740"]) expect(eroeffnung(konto)).toEqual([]);
    expect(eroeffnung("6020")).toEqual(["Zeile 2: Konto 6020 ist ein Erfolgskonto; die Eröffnung übernimmt nur Bestände"]);
    // Umbuchung im laufenden Jahr bleibt gesperrt
    expect(
      manualPostingIssues(
        [
          { account: "3730", debit: 500_00, credit: 0 },
          { account: "3510", debit: 0, credit: 500_00 },
        ],
        "SKR04",
        "gmbh",
      ),
    ).toEqual(["Zeile 1: Konto 3730 führt das Nebenbuch Lohn"]);
  });
});
