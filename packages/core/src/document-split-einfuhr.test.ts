import { describe, expect, it } from "vitest";
import { einfuhrumsatzsteuerPositionenIssues } from "./document-posting.ts";
import { allocateSplitTax, documentSplitPosting, type DocumentSplitLine } from "./document-split.ts";
import { euerAusZeilen } from "./journal-euer.ts";
import { totalsFromTaxes } from "./invoice.ts";

/*
 * Einfuhrumsatzsteuer als Position neben Zoll und Gebühr (#3648): Sammelbeleg des Frachtführers mit 380,00 € Einfuhrumsatzsteuer
 * (Bescheid, 0 %), 45,00 € Zoll (0 %) und 10,00 € Gebühr mit 1,90 € Umsatzsteuer. Nur Testdaten.
 */

const EUST = { SKR03: "1588", SKR04: "1433" } as const;
const BEZUG = { SKR03: "3800", SKR04: "5800" } as const;
const VORSTEUER = { SKR03: "1576", SKR04: "1406" } as const;

const positionen: DocumentSplitLine[] = [
  { category: "einfuhrumsatzsteuer", taxRate: 0, net: 380_00 },
  { category: "zoelle", taxRate: 0, net: 45_00 },
  { category: "bezugsnebenkosten", taxRate: 1900, net: 10_00 },
];
const betraege = [
  { taxRate: 1900, net: 10_00, tax: 1_90 },
  { taxRate: 0, net: 425_00, tax: 0 },
];
const totals = totalsFromTaxes(betraege.map((b) => ({ rate: b.taxRate, base: b.net, tax: b.tax })));
const buchen = (zeilen: DocumentSplitLine[], kr: "SKR03" | "SKR04", abzug: boolean | number = true) =>
  documentSplitPosting(totals, allocateSplitTax(zeilen, betraege), kr, "einzelunternehmen", "bank", abzug);

describe("documentSplitPosting mit Einfuhrumsatzsteuer", () => {
  it.each(["SKR03", "SKR04"] as const)("%s: bucht die Einfuhrumsatzsteuer mit EUSt, Zoll ohne Steuer, Gebühr mit Vorsteuer", (kr) => {
    const zeilen = buchen(positionen, kr);
    const soll = zeilen.filter((l) => l.debit > 0).map((l) => [l.account, l.debit, l.taxCode ?? null]);
    expect(soll).toEqual(
      expect.arrayContaining([
        [EUST[kr], 380_00, "EUSt"],
        [BEZUG[kr], 10_00, "VSt19"],
        [VORSTEUER[kr], 1_90, "VSt19"],
      ]),
    );
    expect(zeilen.reduce((s, l) => s + l.debit - l.credit, 0)).toBe(0);
    expect(zeilen.reduce((s, l) => s + l.debit, 0)).toBe(436_90);
  });

  it("ergibt in jeder Reihenfolge der Positionen dieselben Zeilen", () => {
    const [a, b, c] = positionen as [DocumentSplitLine, DocumentSplitLine, DocumentSplitLine];
    const sortiert = (zeilen: DocumentSplitLine[]) =>
      buchen(zeilen, "SKR03")
        .map((l) => JSON.stringify([l.account, l.debit, l.credit, l.taxCode]))
        .sort();
    const erwartet = sortiert([a, b, c]);
    for (const reihenfolge of [
      [a, c, b],
      [b, a, c],
      [b, c, a],
      [c, a, b],
      [c, b, a],
    ])
      expect(sortiert(reihenfolge)).toEqual(erwartet);
  });

  it("lehnt die Einfuhrumsatzsteuer ohne vollen Vorsteuerabzug und mit § 13b ab", () => {
    expect(() => buchen(positionen, "SKR03", false)).toThrow(RangeError);
    expect(() => buchen(positionen, "SKR03", 5_000)).toThrow(RangeError);
    expect(() => documentSplitPosting(totals, allocateSplitTax(positionen, betraege), "SKR03", "einzelunternehmen", "bank", true, "eu")).toThrow(RangeError);
  });

  it("lässt die Einfuhrumsatzsteuer auf ihrem Konto, wenn die Vorsteuer der Gebühr bis zur Leistung geparkt ist", () => {
    const zeilen = documentSplitPosting(totals, allocateSplitTax(positionen, betraege), "SKR03", "einzelunternehmen", "bank", true, null, false, true);
    expect(zeilen.filter((l) => l.account === "1588").map((l) => [l.debit, l.taxCode])).toEqual([[380_00, "EUSt"]]);
    expect(zeilen.some((l) => l.account === "1576")).toBe(false);
  });

  it("zählt die Einfuhrumsatzsteuer in der EÜR als Vorsteuer, Zoll und Gebühr als Ausgabe", () => {
    const zeilen = buchen(positionen, "SKR03");
    const euer = euerAusZeilen("SKR03", zeilen);
    expect(euer.zeilen.vorsteuer).toBe(381_90);
    expect(
      Object.entries(euer.zeilen)
        .filter(([key]) => key.startsWith("ausgabe:"))
        .reduce((summe, [, betrag]) => summe + (betrag ?? 0), 0),
    ).toBe(55_00);
  });
});

describe("einfuhrumsatzsteuerPositionenIssues", () => {
  const ok = [
    { category: "einfuhrumsatzsteuer", taxRate: 0, tax: 0 },
    { category: "zoelle", taxRate: 0, tax: 0 },
    { category: "bezugsnebenkosten", taxRate: 1900, tax: 190 },
  ];

  it("lässt den Sammelbeleg zu und prüft die Gebühr nicht mit", () => {
    expect(einfuhrumsatzsteuerPositionenIssues(ok, true, 0, null)).toEqual([]);
    expect(einfuhrumsatzsteuerPositionenIssues(ok.slice(1), false, 0, "eu")).toEqual([]);
  });

  it("lehnt Steuersatz, fehlenden Abzug, Privatanteil und § 13b an der Einfuhrumsatzsteuer ab", () => {
    expect(einfuhrumsatzsteuerPositionenIssues([{ category: "einfuhrumsatzsteuer", taxRate: 1900, tax: 0 }, ok[2]!], true, 0, null)[0]).toMatch(
      /Position zu 0 %/,
    );
    expect(einfuhrumsatzsteuerPositionenIssues(ok, false, 0, null)[0]).toMatch(/Ohne Vorsteuerabzug/);
    expect(einfuhrumsatzsteuerPositionenIssues(ok, true, 20, null)[0]).toMatch(/Privatanteil/);
    expect(einfuhrumsatzsteuerPositionenIssues(ok, true, 0, "eu")[0]).toMatch(/§ 13b/);
  });

  it("lehnt einen Privatanteil ab, der von der Einfuhrumsatzsteuer abgespalten ist, nicht aber den der Gebühr", () => {
    const vonEinfuhr = [ok[0]!, { category: "privatentnahme", taxRate: 0, tax: 0, parentId: 1 }, ok[2]!];
    expect(einfuhrumsatzsteuerPositionenIssues(vonEinfuhr, true, 0, null)[0]).toMatch(/Privatanteil/);
    const vonGebuehr = [ok[0]!, ok[2]!, { category: "privatentnahme", taxRate: 1900, tax: 95, parentId: 2 }];
    expect(einfuhrumsatzsteuerPositionenIssues(vonGebuehr, true, 0, null)).toEqual([]);
  });
});
