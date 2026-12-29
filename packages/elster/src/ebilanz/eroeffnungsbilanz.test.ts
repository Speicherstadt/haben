import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { hatJahresPlugin } from "../eric-plugins.ts";
import { parseWorkerCommand } from "../factory.ts";
import { ericHomeIn } from "../install.ts";
import { EricProcessClient } from "../process-client.ts";
import { ericMeldungen } from "../rueckgabepuffer.ts";
import { eroeffnungsbilanzDaten } from "./eroeffnungsbilanz.ts";
import { buildEbilanzXml } from "./xbrl.ts";

/*
 * Eröffnungsbilanz als XBRL, Regeln nach dem Technischen Leitfaden 6.9 und 6.10. Mit echtem ERiC (ERIC_HOME oder ERIC_DIR)
 * zusätzlich lokal geprüft; gesendet wird nichts.
 */
const ericHome = process.env.ERIC_HOME?.trim() || ericHomeIn(resolve(process.env.ERIC_DIR || "data/eric"));

const FAELLE = [
  ["SKR03", 2_500_000, { gezeichnet: "0800", gesellschafter: "0730", nicht: "0820" }],
  ["SKR03", 1_250_000, { gezeichnet: "0800", gesellschafter: "0730", nicht: "0820" }],
  ["SKR04", 2_500_000, { gezeichnet: "2900", gesellschafter: "3510", nicht: "2910" }],
  ["SKR04", 1_250_000, { gezeichnet: "2900", gesellschafter: "3510", nicht: "2910" }],
] as const;

describe.each([
  ["6.9", "2026"],
  ["6.10", "2027"],
] as const)("Eröffnungsbilanz, Taxonomie %s", (taxonomie, jahr) => {
  const gruendung = `${jahr}-03-15`;
  const xmlFuer = (kontenrahmen: "SKR03" | "SKR04", eingefordert: number, gebucht: boolean) =>
    buildEbilanzXml({
      year: Number(jahr),
      gruendung,
      taxonomie,
      rechtsform: "gmbh",
      steuernummer13: "5192050001265",
      firma: { name: "Nordlicht Software GmbH", strasse: "Hafenallee 3", plz: "28217", ort: "Bremen" },
      herstellerId: process.env.ELSTER_HERSTELLER_ID || "12345",
      produktVersion: "0.3.1",
      test: true,
      erstellt: `${jahr}-04-01`,
      ...eroeffnungsbilanzDaten({ stammkapital: 2_500_000, eingefordert }, gebucht ? { kontenrahmen, kontoName: (a) => `Konto ${a}` } : null),
    });
  const wert = (xml: string, name: string) => new RegExp(`<de-gaap-ci:${name.replaceAll(".", "\\.")} [^>]*>([^<]*)<`).exec(xml)?.[1];

  it.each(FAELLE)("%s, eingefordert %i: Bilanzart, Stichtag und Berichtsteile einer Eröffnungsbilanz", (kr, eingefordert) => {
    const xml = xmlFuer(kr, eingefordert, true);
    // Tz. B.14.3.1.3 und B.14.3.1.10: Eröffnungsbilanz ohne GuV, Betriebsvermögensvergleich und Anlagenspiegel
    expect(xml).toContain('statementType.statementType.EB contextRef="D-AKTJAHR"/>');
    expect(xml).not.toContain("statementType.statementType.E ");
    const angekuendigt = [...xml.matchAll(/reportElement\.reportElements\.(\w+) contextRef="D-AKTJAHR"\/>/g)].map((m) => m[1]);
    expect(angekuendigt).toEqual(["EB", "KS"]);
    // Tz. B.9.2: zu nicht angekündigten Teilen keine Angabe, auch nicht leer
    expect(xml).not.toMatch(/<de-gaap-ci:(is\.|BVV|grossCost)/);
    // Tz. B.2.2 und B.14.3.1.6: Stichtag = Beginn des Wirtschaftsjahres, dessen Ende bleibt der 31.12.
    expect(xml).toContain(`<ebilanz:stichtag>${gruendung.replaceAll("-", "")}</ebilanz:stichtag>`);
    expect(xml).toContain(`<xbrli:instant>${gruendung}</xbrli:instant>`);
    expect(xml).toContain(`<xbrli:startDate>${gruendung}</xbrli:startDate><xbrli:endDate>${gruendung}</xbrli:endDate>`);
    expect(xml).toContain(`report.period.balSheetClosingDate contextRef="D-AKTJAHR">${gruendung}<`);
    expect(xml).toContain(`report.period.fiscalYearBegin contextRef="D-AKTJAHR">${gruendung}<`);
    expect(xml).toContain(`report.period.fiscalYearEnd contextRef="D-AKTJAHR">${jahr}-12-31<`);
  });

  it.each(FAELLE)("%s, eingefordert %i: Positionen und Kontennachweis", (kr, eingefordert, konto) => {
    const xml = xmlFuer(kr, eingefordert, true);
    const euro = (cents: number) => (cents / 100).toFixed(2);
    const offen = 2_500_000 - eingefordert;
    expect(wert(xml, "bs.ass")).toBe(euro(eingefordert));
    expect(wert(xml, "bs.eqLiab")).toBe(euro(eingefordert));
    expect(wert(xml, "bs.ass.currAss.receiv.other.unpaidCapital")).toBe(euro(eingefordert));
    expect(wert(xml, "bs.eqLiab.equity.subscribed.corp")).toBe("25000.00");
    expect(wert(xml, "bs.eqLiab.equity.subscribed.unpaidCap")).toBe(offen ? euro(offen) : undefined);
    const nummern = [...xml.matchAll(/accountNumber [^>]*>(\d+)</g)].map((m) => m[1]);
    expect(nummern.sort()).toEqual([konto.gesellschafter, konto.gezeichnet, ...(offen ? [konto.nicht] : [])].sort());
  });

  it("ohne Buchung: 6.9 begründet den fehlenden Kontennachweis, 6.10 nennt je Position „Konto nicht vorhanden“", () => {
    const xml = xmlFuer("SKR03", 1_250_000, false);
    expect(xml).not.toMatch(/accountNumber [^>]*>\d/);
    expect(xml.includes(">NoKS<")).toBe(taxonomie === "6.9");
    expect(xml.match(/notPossible [^>]*>true</g) ?? []).toHaveLength(taxonomie === "6.9" ? 0 : 3);
  });

  (ericHome && hatJahresPlugin(ericHome, `Bilanz_${taxonomie}`) ? it : it.skip)(
    "ERiC nimmt sie an, voll und halb eingefordert, mit und ohne Buchung",
    async () => {
      const client = new EricProcessClient({ ericHome: ericHome!, workerCommand: parseWorkerCommand(process.env.ERIC_WORKER_COMMAND) });
      for (const [kr, eingefordert] of FAELLE)
        for (const gebucht of [true, false]) {
          const result = await client.validate(xmlFuer(kr, eingefordert, gebucht));
          expect(ericMeldungen(result.responseXml), result.message).toEqual([]);
          expect(result.code).toBe(0);
        }
    },
    300_000,
  );
});
