import { describe, expect, it } from "vitest";
import { type AnlagenBuchung, anlagenspiegelAusBuchungen, anlagenspiegelErgaenzt } from "./anlagenspiegel-journal.ts";

const satz = (date: string, soll: string, haben: string, betrag: number): AnlagenBuchung => ({
  date,
  lines: [
    { account: soll, debit: betrag, credit: 0 },
    { account: haben, debit: 0, credit: betrag },
  ],
});
const jahr = (year: number) => ({ von: `${year}-01-01`, bis: `${year}-12-31` });
const PKW = "bs.ass.fixAss.tan.otherEquipm.passengerCars";

describe.each([
  ["SKR03", { pkw: "0320", gwg: "0480", bank: "1200", afaPkw: "4832", afaGwg: "4855", restbuchwert: "2310" }],
  ["SKR04", { pkw: "0520", gwg: "0670", bank: "1800", afaPkw: "6222", afaGwg: "6260", restbuchwert: "6895" }],
] as const)("Anlagenspiegel aus übernommenen Buchungen, %s", (kontenrahmen, k) => {
  const pkw = [satz("2025-10-14", k.pkw, k.bank, 2_160_000), satz("2025-12-31", k.afaPkw, k.pkw, 90_000), satz("2026-12-31", k.afaPkw, k.pkw, 360_000)];

  it("trennt Anschaffung und AfA und trägt sie ins Folgejahr vor", () => {
    expect(anlagenspiegelAusBuchungen(kontenrahmen, pkw, jahr(2025))).toEqual([
      { position: PKW, akAnfang: 0, zugaenge: 2_160_000, abgaenge: 0, afaAnfang: 0, afaJahr: 90_000, afaAbgaenge: 0 },
    ]);
    expect(anlagenspiegelAusBuchungen(kontenrahmen, pkw, jahr(2026))).toEqual([
      { position: PKW, akAnfang: 2_160_000, zugaenge: 0, abgaenge: 0, afaAnfang: 90_000, afaJahr: 360_000, afaAbgaenge: 0 },
    ]);
  });

  it("lässt GWG im Jahr der AfA ausscheiden", () => {
    const gwg = [satz("2025-10-01", k.gwg, k.bank, 50_000), satz("2025-12-31", k.afaGwg, k.gwg, 50_000)];
    expect(anlagenspiegelAusBuchungen(kontenrahmen, gwg, jahr(2025))).toEqual([
      expect.objectContaining({ zugaenge: 50_000, abgaenge: 50_000, afaJahr: 50_000, afaAbgaenge: 50_000 }),
    ]);
    expect(anlagenspiegelAusBuchungen(kontenrahmen, gwg, jahr(2026))).toEqual([]);
  });

  it("rät bei Abgang und Saldenvortrag keine Anschaffungskosten", () => {
    expect(anlagenspiegelAusBuchungen(kontenrahmen, [...pkw, satz("2026-12-31", k.restbuchwert, k.pkw, 1_710_000)], jahr(2026))).toEqual([]);
    expect(anlagenspiegelAusBuchungen(kontenrahmen, [satz("2026-01-01", k.pkw, "9000", 2_070_000)], jahr(2026))).toEqual([]);
  });

  it("ergänzt das Verzeichnis nur, wo die Bilanz es verlangt", () => {
    const zeilen = anlagenspiegelAusBuchungen(kontenrahmen, pkw, jahr(2025));
    expect(anlagenspiegelErgaenzt([], zeilen, { [PKW]: 2_070_000 })).toEqual(zeilen);
    expect(anlagenspiegelErgaenzt(zeilen, zeilen, { [PKW]: 2_070_000 })).toEqual(zeilen);
  });
});
