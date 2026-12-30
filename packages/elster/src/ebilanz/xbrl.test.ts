import { describe, expect, it } from "vitest";
import { EbilanzError, ebilanzSummen } from "./taxonomie.ts";
import { buildEbilanzXml, datenlieferant } from "./xbrl.ts";

describe("E-Bilanz: Summen nach den Rechenregeln der Taxonomie 6.9", () => {
  it("gibt Werte mit Gewicht an die Summen weiter, bis Bilanzsumme und Jahresergebnis", () => {
    const summen = ebilanzSummen(
      {
        "bs.ass.currAss.cashEquiv.bank": 3_200_000,
        "bs.eqLiab.equity.subscribed.corp": 2_500_000,
        "bs.eqLiab.equity.netIncome": 310_000,
        "bs.eqLiab.liab.shareholders.gmbh": 200_000,
        "bs.eqLiab.liab.other.other": 190_000,
        "is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.generalRateVAT": 1_000_000,
        "is.netIncome.regular.operatingTC.otherCost.miscellaneous": 690_000,
      },
      "6.9",
    );
    expect(summen.get("bs.ass.currAss.cashEquiv")).toBe(3_200_000);
    expect(summen.get("bs.ass")).toBe(3_200_000);
    expect(summen.get("bs.eqLiab")).toBe(3_200_000);
    expect(summen.get("bs.eqLiab.equity")).toBe(2_810_000);
    // GuV: Aufwand mit Gewicht −1
    expect(summen.get("is.netIncome")).toBe(310_000);
  });

  it("lehnt Positionen ab, die es in der Taxonomie nicht gibt", () => {
    expect(() => ebilanzSummen({ "bs.ass.gibtEsNicht": 1 }, "6.9")).toThrow(EbilanzError);
    // Stille Gesellschafter einer GmbH hat 6.10 gestrichen
    expect(() => ebilanzSummen({ "bs.eqLiab.liab.shareholders.gmbhSilent": 1 }, "6.10")).toThrow("Taxonomie 6.10");
  });

  it("lehnt eine Bilanz ab, deren Seiten nicht gleich sind", () => {
    expect(() =>
      buildEbilanzXml({
        year: 2025,
        taxonomie: "6.9",
        steuernummer13: "5192050001265",
        firma: { name: "Test GmbH", strasse: "Hafenallee 3", plz: "28217", ort: "Bremen" },
        werte: { "bs.ass.currAss.cashEquiv.bank": 100 },
        konten: [],
        bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 0 },
        anlagen: [],
        herstellerId: "12345",
        produktVersion: "0.0.0",
        test: true,
        erstellt: "2026-03-01",
      }),
    ).toThrow("Aktiva");
  });

  const gmbh = {
    year: 2025,
    taxonomie: "6.9" as const,
    konten: [],
    steuernummer13: "5192050001265",
    firma: { name: "Test GmbH", strasse: "Hafenallee 3", plz: "28217", ort: "Bremen" },
    herstellerId: "12345",
    produktVersion: "0.0.0",
    test: true,
    erstellt: "2026-03-01",
    werte: {
      "bs.ass.currAss.cashEquiv.bank": 100_000,
      "bs.eqLiab.equity.subscribed.corp": 100_000,
    },
  };

  it("lehnt einen Betriebsvermögensvergleich ab, der nicht das Jahresergebnis ergibt", () => {
    expect(() => buildEbilanzXml({ ...gmbh, bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 0 }, anlagen: [] })).toThrow(
      "Betriebsvermögensvergleich",
    );
    expect(buildEbilanzXml({ ...gmbh, bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 100_000 }, anlagen: [] })).toContain(
      "<DatenArt>Bilanz</DatenArt>",
    );
  });

  it("lässt für die GmbH rechtsformfremde Stammdaten weg, auch leer (ERiC ab 43.5, Fehler 170185126)", () => {
    const xml = buildEbilanzXml({ ...gmbh, bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 100_000 }, anlagen: [] });
    for (const position of [
      "report.id.reportElement.reportElements.KKE",
      "report.id.reportElement.reportElements.SGE",
      "report.id.reportElement.reportElements.SGEP",
      "report.id.statementType.tax",
      "company.id.optionKStGs1a",
      "company.id.shareholder.group",
      "company.id.shareholder.currentnumber",
      "company.id.shareholder.SpecialBalanceRequired",
      "company.id.shareholder.extensionRequired",
    ]) {
      expect(xml).not.toContain(`<de-gcd:genInfo.${position}`);
    }
    // Der Gesellschafter selbst bleibt als Mussfeld, leer
    expect(xml).toContain('<de-gcd:genInfo.company.id.shareholder.name contextRef="D-AKTJAHR" xsi:nil="true"/>');
  });

  // Leer (xsi:nil) lehnt ERiC die angekündigte GuV ab: „Zum angekündigten Berichtsbestandteil '…GuV' liegen keine
  // werthaltigen Angaben vor“; mit 0 nimmt es sie an (ERiC 45.2.6.0, eric-ebilanz.test.ts, #2523)
  it("schreibt den Jahresüberschuss eines Jahres ohne Buchung in der GuV mit 0, ab 6.10 mit Eintrag ohne Konto (#2523)", () => {
    const ohneGuV = { ...gmbh, bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 100_000 }, anlagen: [] };
    const jahresueberschuss = '<de-gaap-ci:is.netIncome contextRef="D-AKTJAHR" unitRef="EUR" decimals="2">0.00</de-gaap-ci:is.netIncome>';
    expect(buildEbilanzXml(ohneGuV)).toContain(jahresueberschuss);

    const konten = [
      { account: "1200", name: "Bank", position: "bs.ass.currAss.cashEquiv.bank", betrag: 100_000 },
      { account: "0800", name: "Gezeichnetes Kapital", position: "bs.eqLiab.equity.subscribed.corp", betrag: 100_000 },
    ];
    const xml = buildEbilanzXml({ ...ohneGuV, year: 2027, taxonomie: "6.10", konten });
    expect(xml).toContain(jahresueberschuss);
    const nachweis = xml.match(/<de-gaap-ci:detailedInformation\.accountBalances>.*?<\/de-gaap-ci:detailedInformation\.accountBalances>/g) ?? [];
    const zumErgebnis = nachweis.filter((e) => e.includes(">de-gaap-ci:is.netIncome<"));
    expect(zumErgebnis).toHaveLength(1);
    expect(zumErgebnis[0]).toContain('accountNumber xsi:nil="true"');
    expect(zumErgebnis[0]).toContain('unitRef="EUR" decimals="2">0.00<');
    expect(zumErgebnis[0]).toContain('notPossible contextRef="D-AKTJAHR">true<');
  });

  // Gegenstück zu #2523 für die CI, die ohne ERiC läuft: Mit Buchungen in der GuV bleibt der Jahresüberschuss die Summe der
  // GuV, auch 0, wenn sich Erträge und Aufwendungen aufheben; dann belegen ihn seine Unterpositionen, kein Eintrag ohne Konto
  it.each(["6.9", "6.10"] as const)("lässt den Jahresüberschuss einer GuV mit Buchungen, wie die GuV ihn ergibt (%s)", (taxonomie) => {
    const erloese = "is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.generalRateVAT";
    const sonstige = "is.netIncome.regular.operatingTC.otherCost.miscellaneous";
    const mitGuV = (erloes: number, aufwand: number) => ({
      ...gmbh,
      year: taxonomie === "6.9" ? 2025 : 2027,
      taxonomie,
      werte: {
        "bs.ass.currAss.cashEquiv.bank": 100_000 + erloes - aufwand,
        "bs.eqLiab.equity.subscribed.corp": 100_000,
        "bs.eqLiab.equity.netIncome": erloes - aufwand,
        [erloese]: erloes,
        [sonstige]: aufwand,
      },
      konten: [
        { account: "1200", name: "Bank", position: "bs.ass.currAss.cashEquiv.bank", betrag: 100_000 + erloes - aufwand },
        { account: "0800", name: "Gezeichnetes Kapital", position: "bs.eqLiab.equity.subscribed.corp", betrag: 100_000 },
        { account: "8400", name: "Erlöse 19 % USt", position: erloese, betrag: erloes },
        { account: "4900", name: "Sonstige betriebliche Aufwendungen", position: sonstige, betrag: aufwand },
      ],
      bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 100_000 },
      anlagen: [],
    });
    const jahresueberschuss = (betrag: string) =>
      `<de-gaap-ci:is.netIncome contextRef="D-AKTJAHR" unitRef="EUR" decimals="2">${betrag}</de-gaap-ci:is.netIncome>`;
    expect(buildEbilanzXml(mitGuV(1_000_000, 690_000))).toContain(jahresueberschuss("3100.00"));
    const aufgehoben = buildEbilanzXml(mitGuV(500_000, 500_000));
    expect(aufgehoben).toContain(jahresueberschuss("0.00"));
    expect(aufgehoben).not.toContain(">de-gaap-ci:is.netIncome<");
  });

  it("lehnt einen Anlagenspiegel ab, dessen Buchwert nicht zur Bilanz passt", () => {
    expect(() =>
      buildEbilanzXml({
        ...gmbh,
        bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 100_000 },
        anlagen: [
          { position: "bs.ass.fixAss.tan.otherEquipm.passengerCars", akAnfang: 1_000, zugaenge: 0, abgaenge: 0, afaAnfang: 0, afaJahr: 0, afaAbgaenge: 0 },
        ],
      }),
    ).toThrow("Anlagenspiegel");
  });

  it("weist Sonder-AfA getrennt von der planmäßigen AfA im Anlagenspiegel aus", () => {
    const position = "bs.ass.fixAss.tan.otherEquipm.passengerCars";
    const xml = buildEbilanzXml({
      ...gmbh,
      werte: { [position]: 750_000, "bs.eqLiab.equity.subscribed.corp": 750_000 },
      bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 750_000 },
      anlagen: [{ position, akAnfang: 0, zugaenge: 1_000_000, abgaenge: 0, afaAnfang: 0, afaJahr: 250_000, sonderAfa: 200_000, afaAbgaenge: 0 }],
    });
    const context = `contextRef="D-AS-${position}" unitRef="EUR" decimals="2"`;
    expect(xml).toContain(`accDepr.DeprPeriod.regular ${context}>500.00<`);
    expect(xml).toContain(`accDepr.DeprPeriod.impairment ${context}>2000.00<`);
  });

  it("weist die Fertigstellung einer Anlage im Bau als Umbuchung aus, die sich im Anlagevermögen aufhebt (#3466)", () => {
    const imBau = "bs.ass.fixAss.tan.inConstrAdvPaym.equipmUnderConstr";
    const anlage = "bs.ass.fixAss.tan.otherEquipm.passengerCars";
    const ohne = { abgaenge: 0, afaAnfang: 0, afaAbgaenge: 0 };
    const xml = buildEbilanzXml({
      ...gmbh,
      werte: { [anlage]: 1_525_000, "bs.eqLiab.equity.subscribed.corp": 1_525_000 },
      bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 1_525_000 },
      anlagen: [
        { position: imBau, akAnfang: 1_800_000, zugaenge: 0, afaJahr: 0, umbuchungen: -1_800_000, ...ohne },
        { position: anlage, akAnfang: 0, zugaenge: 0, afaJahr: 275_000, umbuchungen: 1_800_000, ...ohne },
      ],
    });
    const fakt = (position: string) => `gross.movements contextRef="D-AS-${position}" unitRef="EUR" decimals="2">`;
    expect(xml).toContain(`${fakt(imBau)}-18000.00<`);
    expect(xml).toContain(`${fakt(anlage)}18000.00<`);
    expect(xml).toContain(`${fakt("bs.ass.fixAss")}0.00<`);
  });

  it("Absender im Format des Übertragungsprotokolls", () => {
    expect(datenlieferant({ name: "Nordlicht; GmbH", strasse: "Hafenallee 3a", plz: "28217", ort: "Bremen", email: "a@b.de" })).toBe(
      "Nordlicht, GmbH; Hafenallee; 3; a; ; 28217; Bremen; Deutschland; ; a@b.de",
    );
    // Ohne Telefon und E-Mail bleiben die leeren Angaben am Ende stehen; nur ein gekürzter Text verliert sein Leerzeichen
    expect(datenlieferant({ name: "Nordlicht", strasse: "Hafenallee 3", plz: "28217", ort: "Bremen" })).toBe(
      "Nordlicht; Hafenallee; 3; ; ; 28217; Bremen; Deutschland; ; ",
    );
  });
});
