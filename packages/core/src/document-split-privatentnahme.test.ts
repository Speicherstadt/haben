import { describe, expect, it } from "vitest";
import { allocateSplitTax, documentSplitPosting, splitIssues, type DocumentSplitLine } from "./document-split.ts";
import { totalsFromTaxes } from "./invoice.ts";
import { documentPosting } from "./document-posting.ts";
import { euerAusZeilen } from "./journal-euer.ts";
import { documentEuerEffects } from "./euer-beleg.ts";
import { verprobeBuchung } from "./ust-verprobung.ts";

/*
 * Privatentnahme als Zeile einer Aufteilung (#1975). Beispiel aus dem Issue: Telefon und Internet auf einer Rechnung,
 * 42,13 € netto und 8,01 € Vorsteuer (50,14 € brutto). Internet 33,60 € netto zu 25 % privat, Telefon 8,53 € netto zu
 * 40 % privat. Danach: 30,32 € Aufwand, 5,76 € Vorsteuer, 14,06 € Entnahme (11,81 € netto, 2,25 € Steuer).
 */

const ARBEIT = {
  SKR03: { internet: "4925", telefon: "4920", entnahme: "1800", vorsteuer: "1576", verbindlichkeiten: "1600" },
  SKR04: { internet: "6810", telefon: "6805", entnahme: "2100", vorsteuer: "1406", verbindlichkeiten: "3300" },
} as const;

const telefonNetto = 4_213;
const telefonSteuer = 801;
const telefonBrutto = 5_014;
const telefonLines: DocumentSplitLine[] = [
  { category: "internet", taxRate: 1900, net: 2_520 },
  { category: "privatentnahme", taxRate: 1900, net: 840 },
  { category: "telefon", taxRate: 1900, net: 512 },
  { category: "privatentnahme", taxRate: 1900, net: 341 },
];
const telefonAmounts = [{ taxRate: 1900, net: telefonNetto, tax: telefonSteuer }];
const telefonTotals = totalsFromTaxes([{ rate: 1900, base: telefonNetto, tax: telefonSteuer }]);
const sumOf = (werte: number[]) => werte.reduce((s, w) => s + w, 0);

describe("allocateSplitTax mit Privatentnahme", () => {
  it("teilt die Steuer des Satzes zuerst zwischen Betrieb und Entnahme, dann innerhalb der Gruppen", () => {
    const allocated = allocateSplitTax(telefonLines, telefonAmounts);
    // Entnahme 11,81 € netto trägt 2,25 € Steuer, der Betrieb 30,32 € netto die restlichen 5,76 €
    expect(allocated.map((l) => l.tax)).toEqual([479, 160, 97, 65]);
    expect(sumOf(allocated.filter((l) => l.category === "privatentnahme").map((l) => l.tax))).toBe(225);
    expect(sumOf(allocated.map((l) => l.tax))).toBe(telefonSteuer);
  });

  it("hängt nicht von der Reihenfolge ab: fünf Zeilen zu 3 ct, die Entnahme trägt 1 ct", () => {
    const betrieb: DocumentSplitLine[] = Array.from({ length: 4 }, () => ({ category: "sonstiges", taxRate: 1900, net: 3 }));
    const entnahme: DocumentSplitLine = { category: "privatentnahme", taxRate: 1900, net: 3 };
    for (const lines of [
      [entnahme, ...betrieb],
      [...betrieb, entnahme],
    ]) {
      const allocated = allocateSplitTax(lines, [{ taxRate: 1900, net: 15, tax: 3 }]);
      expect(sumOf(allocated.filter((l) => l.category === "privatentnahme").map((l) => l.tax))).toBe(1);
      expect(sumOf(allocated.filter((l) => l.category !== "privatentnahme").map((l) => l.tax))).toBe(2);
    }
  });

  it("spiegelt eine Gutschrift: Entnahme und Betrieb bleiben negativ", () => {
    const lines = telefonLines.map((l) => ({ ...l, net: -l.net }));
    const allocated = allocateSplitTax(lines, [{ taxRate: 1900, net: -telefonNetto, tax: -telefonSteuer }]);
    expect(sumOf(allocated.map((l) => l.tax))).toBe(-telefonSteuer);
    expect(allocated.filter((l) => l.category === "privatentnahme").every((l) => l.tax < 0)).toBe(true);
    expect(allocated.filter((l) => l.category !== "privatentnahme").every((l) => l.tax < 0)).toBe(true);
  });
});

describe("splitIssues mit Privatentnahme", () => {
  it("lässt eine Aufteilung mit mindestens einer betrieblichen Zeile zu", () => {
    expect(splitIssues(allocateSplitTax(telefonLines, telefonAmounts), telefonAmounts)).toEqual([]);
  });

  // Ein ganz privater Beleg (Review #2463): Der Belegeditor kennt keinen Privatanteil am Beleg mehr, nur Positionen
  it("lässt lauter Privatentnahmen zu, auch eine einzige", () => {
    const zwei: DocumentSplitLine[] = [
      { category: "privatentnahme", taxRate: 1900, net: 100 },
      { category: "privatentnahme", taxRate: 1900, net: 200 },
    ];
    const betraege = [{ taxRate: 1900, net: 300, tax: 57 }];
    expect(splitIssues(allocateSplitTax(zwei, betraege), betraege)).toEqual([]);
    const eine: DocumentSplitLine[] = [{ category: "privatentnahme", taxRate: 1900, net: 300 }];
    expect(splitIssues(allocateSplitTax(eine, betraege), betraege)).toEqual([]);
  });
});

describe("documentSplitPosting mit Privatentnahme", () => {
  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    it(`${kontenrahmen}: Entnahme brutto auf das Entnahmekonto, Vorsteuer nur betrieblich`, () => {
      const k = ARBEIT[kontenrahmen];
      const lines = allocateSplitTax(telefonLines, telefonAmounts);
      const posting = documentSplitPosting(telefonTotals, lines, kontenrahmen, "einzelunternehmen", "bank");
      expect(
        posting.map(({ account, debit, credit, taxCode }) => ({ account, debit, credit, taxCode })).sort((a, b) => a.account.localeCompare(b.account)),
      ).toEqual(
        [
          { account: k.entnahme, debit: 1_406, credit: 0, taxCode: null },
          { account: k.internet, debit: 2_520, credit: 0, taxCode: "VSt19" },
          { account: k.telefon, debit: 512, credit: 0, taxCode: "VSt19" },
          { account: k.verbindlichkeiten, debit: 0, credit: telefonBrutto, taxCode: null },
          { account: k.vorsteuer, debit: 576, credit: 0, taxCode: "VSt19" },
        ].sort((a, b) => a.account.localeCompare(b.account)),
      );
      expect(sumOf(posting.map((l) => l.debit))).toBe(sumOf(posting.map((l) => l.credit)));
    });
  }

  it("weist die Entnahme in einer Kapitalgesellschaft ab", () => {
    const lines = allocateSplitTax(telefonLines, telefonAmounts);
    expect(() => documentSplitPosting(telefonTotals, lines, "SKR03", "gmbh", "bank")).toThrow(
      "Privatentnahmen gibt es nur im Einzelunternehmen; GmbH und UG kennen kein Privat",
    );
  });

  it("§ 13b: die Entnahme trägt Netto und Steuer mit dem Steuerschlüssel, Vorsteuer nur für den Betrieb (#542)", () => {
    const lines = allocateSplitTax(
      [
        { category: "software", taxRate: 1900, net: 1_000 },
        { category: "privatentnahme", taxRate: 1900, net: 200 },
      ],
      [{ taxRate: 1900, net: 1_200, tax: 228 }],
    );
    // Bei § 13b wird nur netto gezahlt; die Steuer geht ans Finanzamt
    const totals = { net: 1_200, tax: 228, gross: 1_200, taxes: [{ rate: 1900, base: 1_200, tax: 228 }] };
    const posting = documentSplitPosting(totals, lines, "SKR03", "einzelunternehmen", "bank", true, "eu");
    const byKonto = new Map(posting.map((l) => [`${l.account}|${l.taxCode}`, l.debit]));
    expect(byKonto.get("4964|RC13bEU")).toBe(1_000);
    expect(byKonto.get("1800|RC13bEU")).toBe(200);
    // Die Steuer auf die Entnahme ohne Steuerschlüssel, wie beim Privatanteil am Beleg (documentPosting)
    expect(byKonto.get("1800|null")).toBe(38);
    expect(byKonto.get("1577|VSt13b")).toBe(190);
    expect(sumOf(posting.map((l) => l.debit))).toBe(sumOf(posting.map((l) => l.credit)));
  });

  it("§ 13b: die Steuer auf die Entnahme zählt in der EÜR als Umsatzsteuer auf die Entnahme wie beim Privatanteil am Beleg (#1975)", () => {
    // 10,00 € netto, 1,90 € Steuer nach § 13b, davon 2,00 € netto und 0,38 € Steuer privat. Die 1,90 € gehen mit der
    // Voranmeldung ans Finanzamt (gezahlte USt), abgezogen werden nur 1,52 €: Die 0,38 € sind keine Betriebsausgabe.
    const lines = allocateSplitTax(
      [
        { category: "software", taxRate: 1900, net: 800 },
        { category: "privatentnahme", taxRate: 1900, net: 200 },
      ],
      [{ taxRate: 1900, net: 1_000, tax: 190 }],
    );
    const totals = { net: 1_000, tax: 190, gross: 1_000, taxes: [{ rate: 1900, base: 1_000, tax: 190 }] };
    const aufgeteilt = documentSplitPosting(totals, lines, "SKR03", "einzelunternehmen", "bank", true, "eu");
    // Vergleich: derselbe Beleg ohne Aufteilung mit 20 % Privatanteil ergibt 0,38 € Umsatzsteuer auf die Entnahme
    const ganzerBeleg = documentPosting(totals, "software", "SKR03", "einzelunternehmen", "bank", true, undefined, 20, "eu");
    expect(euerAusZeilen("SKR03", ganzerBeleg).zeilen.vereinnahmteUst ?? 0).toBe(38);
    // Die EÜR aus dem Journal und die aus den Zahlungen ebenso
    const effekt = documentEuerEffects(
      {
        kind: "document",
        date: "2026-09-20",
        paid: 1_000,
        totals: { ...totals, tax: 0, taxes: [{ rate: 1900, base: 1_000, tax: 0 }] },
        category: "software",
        splits: lines,
        selbstGeschuldet: [190],
      },
      [{ id: "z", paid: 1_000, reversesId: null }],
    ).get("z")!;
    expect({ journal: euerAusZeilen("SKR03", aufgeteilt).zeilen.vereinnahmteUst ?? 0, zahlungen: effekt.privateUst }).toEqual({ journal: 38, zahlungen: 38 });
  });
});

describe("Ganz privater Beleg (Review #2463)", () => {
  for (const kontenrahmen of ["SKR03", "SKR04"] as const) {
    it(`${kontenrahmen}: brutto auf das Entnahmekonto, keine Vorsteuer, wie 100 % Privatanteil am Beleg`, () => {
      const k = ARBEIT[kontenrahmen];
      const betraege = [{ taxRate: 1900, net: 10_000, tax: 1_900 }];
      const totals = totalsFromTaxes([{ rate: 1900, base: 10_000, tax: 1_900 }]);
      const lines = allocateSplitTax([{ category: "privatentnahme", taxRate: 1900, net: 10_000 }], betraege);
      const posting = documentSplitPosting(totals, lines, kontenrahmen, "einzelunternehmen", "bank");
      const konten = (zeilen: typeof posting) => zeilen.map(({ account, debit, credit, taxCode }) => ({ account, debit, credit, taxCode }));
      expect(konten(posting)).toEqual([
        { account: k.entnahme, debit: 11_900, credit: 0, taxCode: null },
        { account: k.verbindlichkeiten, debit: 0, credit: 11_900, taxCode: null },
      ]);
      const ganzerBeleg = documentPosting(totals, "telefon", kontenrahmen, "einzelunternehmen", "bank", true, undefined, 100);
      expect(konten(posting)).toEqual(konten(ganzerBeleg));
      expect(verprobeBuchung(kontenrahmen, "ist", posting)).toEqual([]);
    });
  }
});

describe("Entnahmezeile ohne Steuerschlüssel (#1975)", () => {
  const lines: DocumentSplitLine[] = [
    { category: "telefon", taxRate: 1900, net: 9_000 },
    { category: "privatentnahme", taxRate: 1900, net: 1_000 },
  ];
  const totals = totalsFromTaxes([{ rate: 1900, base: 10_000, tax: 1_900 }]);
  const posting = documentSplitPosting(totals, allocateSplitTax(lines, [{ taxRate: 1900, net: 10_000, tax: 1_900 }]), "SKR03", "einzelunternehmen", "bank");

  it("bucht die Entnahme brutto ohne Steuerschlüssel, wie den Privatanteil am Beleg", () => {
    expect(posting.find((l) => l.account === "1800")).toMatchObject({ debit: 1_190, taxCode: null });
  });

  it("die Verprobung erkennt eine fehlende Vorsteuer trotz Entnahmezeile", () => {
    const manipuliert = posting.map((l) =>
      l.account === "1576" ? { ...l, debit: l.debit - 1_190 } : l.account === "1600" ? { ...l, credit: l.credit - 1_190 } : l,
    );
    expect(verprobeBuchung("SKR03", "ist", manipuliert as Parameters<typeof verprobeBuchung>[2])).not.toEqual([]);
  });
});
