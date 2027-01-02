import { describe, expect, it } from "vitest";
import { buildEuerXml, type AveuerAnlage } from "./euer-erklaerung.ts";

/* Anlage AVEÜR, Abschnitt „Immaterielle Wirtschaftsgüter“ (#4680); Feldkennungen mit ERiC 45.2.6.0 geprüft */

const base = {
  year: 2025,
  steuernummer13: "2893081508152",
  bundesland: "BW",
  absender: { name: "Muster Testfirma", strasse: "Teststr. 1", plz: "70173", ort: "Stuttgart" },
  herstellerId: "74931",
  produktVersion: "0.1.0",
  test: true,
  allgemein: { artDesBetriebs: "Softwareentwicklung", einkunftsart: "selbstaendig" as const },
};

const marke: AveuerAnlage = {
  gruppe: "immateriell",
  bezeichnung: "Testmarke",
  anschaffung: "2025-02-01",
  anschaffungskosten: 600_000,
  buchwertBeginn: 600_000,
  afa: 55_000,
  abgang: 0,
  buchwertEnde: 545_000,
};

const block = (xml: string, name: string) => new RegExp(`<${name}>[\\s\\S]*?</${name}>`).exec(xml)?.[0] ?? "";

describe("AVEÜR: immaterielle Wirtschaftsgüter", () => {
  it("schreibt Einzelwerte und Summe in ihren Abschnitt, nicht zu den beweglichen", () => {
    const xml = buildEuerXml({ ...base, figures: { afaImmateriell: 55_000 }, anlagen: [marke] });
    const immateriell = block(xml, "Immaterielle_WG").replace(/\s/g, "");
    expect(immateriell).toContain("<Einz><E6007244>Testmarke</E6007244><E6007258>01.02.2025</E6007258><E6007245>6000,00</E6007245>");
    expect(immateriell).toContain("<E6007248>550,00</E6007248><E6007250>5450,00</E6007250></Einz>");
    expect(immateriell).toContain("<Sum><E6007224>6000,00</E6007224><E6007225>6000,00</E6007225><E6007227>550,00</E6007227>");
    expect(xml).not.toContain("<Bewegliche_WG>");
    expect(xml).toContain("<E6002001>550,00</E6002001>");
    expect(xml).not.toContain("<E6002101>");
  });

  it("nennt das Anschaffungsdatum erst ab 2025", () => {
    expect(buildEuerXml({ ...base, year: 2024, figures: {}, anlagen: [marke] })).not.toContain("E6007258");
  });

  it("meldet den Restbuchwert eines Abgangs und zählt nicht in die Summen der beweglichen", () => {
    const auto: AveuerAnlage = { ...marke, gruppe: "kfz", bezeichnung: "Testwagen", afa: 100_000, elektro: false };
    const xml = buildEuerXml({ ...base, figures: {}, anlagen: [{ ...marke, abgang: 545_000, buchwertEnde: 0 }, auto] }).replace(/\s/g, "");
    expect(xml).toContain("<E6007249>5450,00</E6007249>");
    expect(xml).toContain("<E6007228>5450,00</E6007228>");
    expect(xml).toContain("<E6007372>1000,00</E6007372>");
    expect(xml.indexOf("<Immaterielle_WG>")).toBeLessThan(xml.indexOf("<Bewegliche_WG>"));
  });
});
