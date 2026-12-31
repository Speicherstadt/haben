import { TAX_TREATMENTS, type TaxTreatment } from "@haben/core";
import { describe, expect, it } from "vitest";
import { mitBasis, positionsbetragName, preisBasis, summenName, summenzeilen, weistSteuerAus } from "./preis-worte.ts";

const namen = (behandlung: TaxTreatment, priceMode: "netto" | "brutto") => {
  const basis = preisBasis(behandlung, priceMode);
  return [mitBasis("Einzelpreis", basis), positionsbetragName(basis), summenName(weistSteuerAus(behandlung))];
};

describe("Wörter für Preise und Summen (#4498)", () => {
  it("nennt mit Umsatzsteuer netto oder brutto", () => {
    expect(namen("regulaer", "netto")).toEqual(["Einzelpreis netto", "Gesamt netto", "Brutto"]);
    expect(namen("regulaer", "brutto")).toEqual(["Einzelpreis brutto", "Gesamt brutto", "Brutto"]);
  });

  it("nennt ohne Steuerausweis keins von beiden, auch wenn der Beleg noch „brutto“ gespeichert hat", () => {
    const ohne = (Object.keys(TAX_TREATMENTS) as TaxTreatment[]).filter((t) => !TAX_TREATMENTS[t].showsVat);
    expect(ohne).toEqual(expect.arrayContaining(["kleinunternehmer", "reverse_charge"]));
    for (const behandlung of ohne) expect(namen(behandlung, "brutto")).toEqual(["Einzelpreis", "Betrag", "Gesamtbetrag"]);
  });

  it("zeigt mit Umsatzsteuer Netto, jeden Steuersatz und Brutto, die Kaution davor", () => {
    const steuern = [
      { label: "Umsatzsteuer 19 %", tax: 1_900 },
      { label: "Umsatzsteuer 7 %", tax: 700 },
    ];
    const zeilen = summenzeilen({ geld: String, steuerAusgewiesen: true, net: 20_000, steuern, gross: 27_600, kaution: 5_000 });
    expect(zeilen.map(({ label, value }) => [label, value])).toEqual([
      ["Netto", "20000"],
      ["Umsatzsteuer 19 %", "1900"],
      ["Umsatzsteuer 7 %", "700"],
      ["Kaution (ohne Umsatzsteuer)", "5000"],
      ["Brutto", "27600"],
    ]);
    expect(zeilen.map((z) => z.strong ?? false)).toEqual([false, false, false, false, true]);
  });
});
