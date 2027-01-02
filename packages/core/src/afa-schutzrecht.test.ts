import { describe, expect, it } from "vitest";
import { ASSET_ACCOUNTS, assetAccount, assetIssues, depreciationAccount, depreciationSchedule, istImmateriell, type ScheduleAsset } from "./afa.ts";
import { restbuchwertKonto } from "./afa-entnahme.ts";
import { EBILANZ_KONTEN } from "./ebilanz.ts";
import { euerZuordnung } from "./journal-euer.ts";
import { ledgerManagedAccounts } from "./manual.ts";

/* Gekaufte gewerbliche Schutzrechte (#4680); Konten nach DATEV-Kontenrahmen 2026 */

const marke: ScheduleAsset = { kind: "schutzrecht", method: "linear", acquisitionDate: "2026-04-15", cost: 600_000, usefulLifeMonths: 120 };

describe.each([
  ["SKR03", { anlage: "0020", afa: "4822", restbuchwert: "2311" }],
  ["SKR04", { anlage: "0120", afa: "6200", restbuchwert: "6896" }],
] as const)("Schutzrecht in %s (#4680)", (kr, konten) => {
  it("bucht auf die Konten für immaterielle Vermögensgegenstände", () => {
    expect(assetAccount("schutzrecht", "linear", kr)).toBe(konten.anlage);
    expect(depreciationAccount("schutzrecht", "linear", kr)).toBe(konten.afa);
    expect(restbuchwertKonto(kr, null, 100, "schutzrecht")).toBe(konten.restbuchwert);
  });

  it("zählt AfA und Restbuchwert in eigenen Zeilen der EÜR", () => {
    expect(euerZuordnung(kr, konten.afa)).toBe("afaImmateriell");
    expect(euerZuordnung(kr, konten.restbuchwert)).toBe("restbuchwert");
  });

  it("ordnet Verkaufserlöse immaterieller Güter in der E-Bilanz ein", () => {
    const [gewinn, verlust] = kr === "SKR03" ? ["8837", "8817"] : ["4850", "6890"];
    expect(EBILANZ_KONTEN[kr][gewinn!]).toEqual(["is.netIncome.regular.operatingTC.otherOpRevenue.disposFixAss.sale.intan"]);
    expect(EBILANZ_KONTEN[kr][verlust!]).toEqual(["is.netIncome.regular.operatingTC.otherCost.disposFixAss.sale.intan"]);
  });

  it("steht in der E-Bilanz bei den immateriellen Werten", () => {
    expect(EBILANZ_KONTEN[kr][konten.anlage]).toEqual(["bs.ass.fixAss.intan.concessionBrands.tradeMarks"]);
    expect(EBILANZ_KONTEN[kr][konten.afa]).toEqual(["is.netIncome.regular.operatingTC.deprAmort.fixAss.otherIntan"]);
    expect(EBILANZ_KONTEN[kr][konten.restbuchwert]).toEqual(["is.netIncome.regular.operatingTC.otherCost.disposFixAss.bookValue.intan"]);
  });

  it("führt die Konten nur über das Anlagenverzeichnis", () => {
    for (const konto of Object.values(konten)) expect(ledgerManagedAccounts(kr).get(konto)).toBe("Anlagen");
    expect(Object.values(ASSET_ACCOUNTS[kr].anlage)).toContain(konten.anlage);
  });
});

describe("Regeln für Schutzrechte (#4680)", () => {
  it("nur Schutzrechte sind immateriell", () => {
    expect(istImmateriell("schutzrecht")).toBe(true);
    expect(istImmateriell("sonstiges")).toBe(false);
  });

  it("schreibt linear und monatsgenau ab", () => {
    expect(assetIssues(marke)).toEqual([]);
    // April bis Dezember: 9 von 120 Monaten
    expect(depreciationSchedule(marke, 2026)[0]).toMatchObject({ depreciation: 45_000, closing: 555_000 });
  });

  it("verlangt eine Nutzungsdauer", () => {
    expect(assetIssues({ ...marke, usefulLifeMonths: null })).toContain("Nutzungsdauer fehlt");
  });

  it.each(["degressiv", "gwg", "sammelposten", "digital", "elektro"] as const)("lehnt die Methode %s ab", (method) => {
    expect(assetIssues({ ...marke, method })).toContain("Gewerbliche Schutzrechte werden nur linear abgeschrieben");
  });

  it("lehnt Sonder-AfA ab", () => {
    expect(assetIssues({ ...marke, specialDepreciation: [{ year: 2026, amount: 1_000 }] })).toContain(
      "Sonder-AfA nach § 7g EStG nur für bewegliche Wirtschaftsgüter",
    );
  });
});
