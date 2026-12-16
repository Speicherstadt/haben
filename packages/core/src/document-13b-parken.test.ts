import { describe, expect, it } from "vitest";
import { documentSplitPosting, type AllocatedSplitLine } from "./document-split.ts";
import { kennzahlenAusJournal } from "./journal-kennzahlen.ts";
import { kontoart } from "./ledger.ts";
import { ACCOUNT_NAMES, ACCOUNTS, documentPosting, EXPENSE_CATEGORIES, type Kontenrahmen, type PostingLine } from "./posting.ts";

/*
 * § 13b Abs. 1 UStG mit Leistung in einem Monat nach dem Belegmonat (#2181): Die Steuer entsteht erst mit Ablauf des
 * Monats der Leistung, bei Zahlung vorher insoweit mit Ablauf des Monats der Zahlung (§ 13b Abs. 4 Satz 2 UStG). Die
 * Belegbuchung parkt deshalb: Aufwand ohne Steuerschlüssel (sonst zählte Kz 46 sofort), Umsatzsteuer auf SKR03 1725 /
 * SKR04 3865 („Umsatzsteuer in Folgeperiode fällig“), Vorsteuer auf SKR03 1548 / SKR04 1434 mit VSt13b. Keine Zeile
 * zählt in der Voranmeldung, bis die Umbuchung sie dorthin bringt. Erfundener Fall: Cloud-Dienst, 1.000,00 € netto zu 19 %.
 */

const KONTENRAHMEN: Kontenrahmen[] = ["SKR03", "SKR04"];

/** § 13b: gezahlt wird nur netto */
const totals = { net: 100_000, tax: 19_000, gross: 100_000, taxes: [{ rate: 1900, base: 100_000, tax: 19_000 }] };

/** Saldo je Konto und Steuerschlüssel (Soll − Haben) */
const salden = (lines: PostingLine[]) => {
  const result: Record<string, number> = {};
  for (const l of lines) result[`${l.account}|${l.taxCode ?? ""}`] = (result[`${l.account}|${l.taxCode ?? ""}`] ?? 0) + l.debit - l.credit;
  return result;
};

const ausgeglichen = (lines: PostingLine[]) => lines.reduce((s, l) => s + l.debit - l.credit, 0) === 0;

/** Kennzahlen ohne die Nullen */
const kennzahlen = (kr: Kontenrahmen, lines: PostingLine[]) =>
  Object.fromEntries(Object.entries(kennzahlenAusJournal(kr, "soll", [lines])).filter(([, v]) => v !== 0));

describe.each(KONTENRAHMEN)("§ 13b geparkt bis zur Ausführung (%s, #2181)", (kr) => {
  const a = ACCOUNTS[kr];
  const software = EXPENSE_CATEGORIES.software[kr];

  it("das Konto: SKR03 1725 / SKR04 3865, Bestandskonto mit dem Namen aus dem DATEV-Kontenrahmen 2026", () => {
    expect(a.ustRcNochNichtEntstanden).toBe(kr === "SKR03" ? "1725" : "3865");
    expect(ACCOUNT_NAMES[kr][a.ustRcNochNichtEntstanden]).toBe("Umsatzsteuer in Folgeperiode fällig (§§ 13 Abs. 1 Nr. 6 und 13b Abs. 2 UStG)");
    expect(kontoart(kr, a.ustRcNochNichtEntstanden)).toBe("bestand");
  });

  it("Aufwand ohne Steuerschlüssel, Umsatzsteuer auf das Konto „in Folgeperiode fällig“, Vorsteuer auf das Zwischenkonto", () => {
    const lines = documentPosting(totals, "software", kr, "einzelunternehmen", "bank", true, undefined, 0, "eu", false, true);
    expect(salden(lines)).toEqual({
      [`${software}|`]: 100_000,
      [`${a.vorsteuerNochNichtAbziehbar}|VSt13b`]: 19_000,
      [`${a.ustRcNochNichtEntstanden}|RC13bEU`]: -19_000,
      [`${a.verbindlichkeiten}|`]: -100_000,
    });
    expect(ausgeglichen(lines)).toBe(true);
    // Keine Kennzahl: weder Kz 46/47 noch Kz 67 im Belegmonat
    expect(kennzahlen(kr, lines)).toEqual({});
  });

  it("ohne Vorsteuerabzug (Kleinunternehmer): die Steuer als Aufwand daneben, nichts auf dem Zwischenkonto", () => {
    const lines = documentPosting(totals, "software", kr, "einzelunternehmen", "bank", false, undefined, 0, "eu", false, true);
    expect(salden(lines)).toEqual({
      [`${software}|`]: 100_000,
      [`${software}|keineVSt`]: 19_000,
      [`${a.ustRcNochNichtEntstanden}|RC13bEU`]: -19_000,
      [`${a.verbindlichkeiten}|`]: -100_000,
    });
    expect(kennzahlen(kr, lines)).toEqual({});
  });

  it("Privatanteil 30 %: das private Netto ohne Steuerschlüssel auf den Entnahmen, abziehbar 133,00 €", () => {
    const lines = documentPosting(totals, "software", kr, "einzelunternehmen", "bank", true, undefined, 30, "eu", false, true);
    expect(salden(lines)).toEqual({
      [`${software}|`]: 70_000,
      [`${a.privatentnahmen}|`]: 30_000 + 5_700,
      [`${a.vorsteuerNochNichtAbziehbar}|VSt13b`]: 13_300,
      [`${a.ustRcNochNichtEntstanden}|RC13bEU`]: -19_000,
      [`${a.verbindlichkeiten}|`]: -100_000,
    });
    expect(kennzahlen(kr, lines)).toEqual({});
  });

  it("Teilabzug 50 %: abziehbar 95,00 €, der Rest Aufwand mit keineVSt", () => {
    const halb = { ...totals, taxes: [{ ...totals.taxes[0]!, vorsteuerAnteil: 5_000 }] };
    const lines = documentPosting(halb, "software", kr, "einzelunternehmen", "bank", true, undefined, 0, "eu", false, true);
    expect(salden(lines)).toMatchObject({ [`${a.vorsteuerNochNichtAbziehbar}|VSt13b`]: 9_500, [`${software}|keineVSt`]: 9_500 });
  });

  it("Drittland, Erwerb und Einfuhrumsatzsteuer parken nicht: ihr Zeitpunkt steht beim Buchen fest", () => {
    expect(() => documentPosting(totals, "software", kr, "einzelunternehmen", "bank", true, undefined, 0, "drittland", false, true)).toThrow(RangeError);
    expect(() => documentPosting(totals, "wareneinkauf", kr, "einzelunternehmen", "bank", true, undefined, 0, "ig_erwerb", false, true)).toThrow(RangeError);
  });

  it("Aufteilung: jede Zeile ohne Steuerschlüssel, die Steuer je Satz auf den Parkkonten, auch mit Entnahme", () => {
    const zeilen: AllocatedSplitLine[] = [
      { category: "software", taxRate: 1900, net: 60_000, tax: 11_400 },
      { category: "werbung", taxRate: 1900, net: 30_000, tax: 5_700 },
      { category: "privatentnahme", taxRate: 1900, net: 10_000, tax: 1_900 },
    ];
    const lines = documentSplitPosting(totals, zeilen, kr, "einzelunternehmen", "bank", true, "eu", false, true);
    expect(salden(lines)).toEqual({
      [`${software}|`]: 60_000,
      [`${EXPENSE_CATEGORIES.werbung[kr]}|`]: 30_000,
      [`${a.privatentnahmen}|`]: 11_900,
      [`${a.vorsteuerNochNichtAbziehbar}|VSt13b`]: 17_100,
      [`${a.ustRcNochNichtEntstanden}|RC13bEU`]: -19_000,
      [`${a.verbindlichkeiten}|`]: -100_000,
    });
    expect(ausgeglichen(lines)).toBe(true);
    expect(kennzahlen(kr, lines)).toEqual({});
    expect(() => documentSplitPosting(totals, zeilen, kr, "einzelunternehmen", "bank", true, "drittland", false, true)).toThrow(RangeError);
  });
});
