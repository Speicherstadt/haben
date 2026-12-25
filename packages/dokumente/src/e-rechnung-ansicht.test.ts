import { readFileSync, readdirSync } from "node:fs";
import { readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";
import { describe, expect, it } from "vitest";
import { angabeText, type ERechnungAbschnitt, type ERechnungZeile, eRechnungAnsicht, MAX_ANGABEN } from "./e-rechnung-ansicht.ts";
import { codeTeile } from "./e-rechnung-marke.ts";

const ordner = new URL("../test-fixtures/e-rechnung/", import.meta.url);
const ansicht = (xml: string) => eRechnungAnsicht(readEInvoiceDocument(xml));
/** Ein Code als „gelesen [Tooltip]“ */
const lesbar = (wert: string) =>
  codeTeile(wert)
    .map((teil) => (teil.tooltip ? `${teil.text} [${teil.tooltip}]` : teil.text))
    .join("");
const zeilen = (abschnitt: ERechnungAbschnitt): ERechnungZeile[] => [
  ...abschnitt.zeilen.map((zeile) => ({ ...zeile, wert: lesbar(zeile.wert) })),
  ...abschnitt.abschnitte.flatMap(zeilen),
];
const titel = (abschnitt: ERechnungAbschnitt): string[] => [abschnitt.titel, ...abschnitt.abschnitte.flatMap(titel)];

/** Was man liest und was im Tooltip steht, je für sich */
const stuecke = (wert: string) => codeTeile(wert).flatMap((teil) => [teil.text, teil.tooltip ?? ""]);
const rohzeilen = (abschnitt: ERechnungAbschnitt): ERechnungZeile[] => [...abschnitt.zeilen, ...abschnitt.abschnitte.flatMap(rohzeilen)];

describe("angabeText", () => {
  it("schreibt Daten und Beträge deutsch, ohne zu rechnen", () => {
    expect(angabeText("BT-2", "20261002")).toBe("02.10.2026");
    expect(angabeText("BT-2", "2026-10-02")).toBe("02.10.2026");
    expect(angabeText("BT-115", "1234567.5")).toBe("1.234.567,50");
    expect(angabeText("BT-146", "-0.1234")).toBe("-0,1234");
    expect(angabeText("BT-1", "2026.10")).toBe("2026.10");
    expect(angabeText("BT-115", "12,5")).toBe("12,5");
  });
});

describe("Codes", () => {
  it("stehen mit Namen da, mit Code im Tooltip, unbekannte wie in der Rechnung", () => {
    const faelle = [
      ["BT-3", "380", "Rechnung [Rechnung (380)]"],
      ["BT-81", "58", "Überweisung [SEPA-Überweisung (58)]"],
      ["BT-118", "AE", "Reverse Charge [Steuerschuld beim Leistungsempfänger (AE)]"],
      ["BT-130", "H87", "Stk. [Stück (H87)]"],
      ["BT-40", "DE", "Deutschland [Deutschland (DE)]"],
      ["BT-5", "EUR", "Euro [Euro (EUR)]"],
      ["BT-130", "XYZ", "XYZ"],
      ["BT-3", "toString", "toString"],
      ["BT-40", "Deutschland", "Deutschland"],
      ["BT-1", "380", "380"],
    ] as const;
    for (const [term, code, text] of faelle) expect(lesbar(angabeText(term, code)), `${term} ${code}`).toBe(text);
    expect(lesbar(angabeText(undefined, "VAT", "TypeCode"))).toBe("Umsatzsteuer [Umsatzsteuer (VAT)]");
  });
});

describe("eRechnungAnsicht", () => {
  it.each(readdirSync(ordner).filter((name) => name.endsWith(".xml")))("zeigt jeden Wert aus %s", (name) => {
    const dokument = readEInvoiceDocument(readFileSync(new URL(name, ordner), "utf8"));
    const { alles, prozess, anhaenge } = eRechnungAnsicht(dokument);
    // Zusammengefasste Zeilen tragen ihre Angaben durch „ · “ getrennt
    const werte = [alles, ...prozess]
      .flatMap(rohzeilen)
      .flatMap((zeile) => stuecke(zeile.wert))
      .flatMap((teil) => [teil, ...teil.split(/ · |\n/)]);
    werte.push(...anhaenge.flatMap((anhang) => [anhang.name, anhang.kennung ?? "", anhang.beschreibung ?? "", anhang.adresse ?? ""]));
    // In der Anschrift stehen Ort und Region hinter der PLZ, die Einheit hinter der Menge
    const inZeile = (term: string | undefined, wert: string) =>
      /^BT-(37|39|52|54|66|68|77|79|130|150)$/.test(term ?? "") && werte.some((zeile) => zeile.includes(wert));
    const fehlt: string[] = [];
    const pruefen = (element: typeof dokument.root, eltern = "") => {
      // Zuschlag oder Nachlass nennt die Gruppe
      if (element.name === "ChargeIndicator") return;
      // BT-5 steht hinter den Beträgen
      // Die Art 916 sagt schon die Überschrift „Anhänge“
      const unterlage = element.name.endsWith("TypeCode") && element.value === "916";
      const erwartet =
        unterlage || element.term === "BT-125" || element.term === "BT-5" || !element.value
          ? ""
          : angabeText(element.term, element.value, eltern === "TaxScheme" ? "TypeCode" : element.name);
      // Bei einem Code zählt „Name (Code)“ aus dem Tooltip
      const gesucht = codeTeile(erwartet)
        .map((teil) => teil.tooltip ?? teil.text)
        .join("");
      if (gesucht && !werte.some((wert) => wert.startsWith(gesucht)) && !inZeile(element.term, gesucht)) fehlt.push(`${element.name}: ${element.value}`);
      // Das Schema neben einer Steuernummer sagt schon ihr Name (USt-IdNr. oder Steuernummer)
      const nummer = element.name === "PartyTaxScheme" && element.children.some((kind) => kind.name === "CompanyID" && kind.term);
      for (const kind of element.children) if (!(nummer && kind.name === "TaxScheme")) pruefen(kind, element.name);
    };
    pruefen(dokument.root);
    expect(fehlt).toEqual([]);
  });

  it("gliedert CII und UBL nach den Gruppen der Norm", () => {
    for (const name of ["brutto-980-zugferd.xml", "brutto-980-xrechnung-ubl.xml"]) {
      const { alles, keineERechnung, gekuerzt } = ansicht(readFileSync(new URL(name, ordner), "utf8"));
      expect(titel(alles)).toEqual(expect.arrayContaining(["Verkäufer", "Käufer", "Position", "Summen", "Umsatzsteuer je Satz"]));
      expect(zeilen(alles)).toContainEqual(expect.objectContaining({ bt: "BT-1", name: "Rechnungsnummer" }));
      expect([keineERechnung, gekuerzt]).toEqual([false, false]);
    }
  });

  it("ordnet die Gruppen für Leser, den Prozess zuletzt", () => {
    for (const name of ["brutto-980-zugferd.xml", "brutto-980-xrechnung-ubl.xml"]) {
      const { alles, prozess } = ansicht(readFileSync(new URL(name, ordner), "utf8"));
      const folge = [...new Set(alles.abschnitte.map((abschnitt) => abschnitt.titel))];
      const erwartet = ["Verkäufer", "Käufer", "Position", "Umsatzsteuer je Satz", "Summen", "Zahlung"];
      expect(folge.filter((t) => erwartet.includes(t))).toEqual(erwartet);
      expect(folge).not.toContain("Prozess");
      expect(prozess.map((abschnitt) => abschnitt.titel)).toEqual(["Prozess"]);
    }
  });

  it("fasst Satz, Kategorie und Steuerart je Gruppe in eine Zeile", () => {
    const { alles } = ansicht(readFileSync(new URL("brutto-980-zugferd.xml", ordner), "utf8"));
    const steuer = zeilen(alles).filter((zeile) => zeile.name === "Steuersatz");
    expect(steuer.map((zeile) => zeile.wert)).toEqual(Array(2).fill("19 % [Regelsatz (S) · Umsatzsteuer (VAT)]"));
    expect(zeilen(alles).map((zeile) => zeile.name)).not.toContain("Steuerart");
    expect(angabeText("BT-119", "7.5")).toBe("7,5 %");
  });

  it("schreibt die Währung hinter jeden Betrag statt in eine eigene Zeile", () => {
    for (const name of ["brutto-980-zugferd.xml", "brutto-980-xrechnung-ubl.xml"]) {
      const alle = zeilen(ansicht(readFileSync(new URL(name, ordner), "utf8")).alles);
      expect(alle.map((zeile) => zeile.bt)).not.toContain("BT-5");
      for (const bt of ["BT-110", "BT-115", "BT-146"]) expect(alle.find((zeile) => zeile.bt === bt)?.wert, bt).toMatch(/^\d+,\d{2} €$/);
    }
    const fremd = ansicht(
      '<Invoice><DocumentCurrencyCode>CHF</DocumentCurrencyCode><TaxCurrencyCode>EUR</TaxCurrencyCode><TaxTotal><TaxAmount currencyID="EUR">1.00</TaxAmount></TaxTotal><LegalMonetaryTotal><PayableAmount>2.00</PayableAmount></LegalMonetaryTotal></Invoice>',
    );
    expect(zeilen(fremd.alles).map((zeile) => zeile.wert)).toEqual(expect.arrayContaining(["1,00 €", "2,00 CHF"]));
    expect(zeilen(ansicht("<Invoice><DocumentCurrencyCode>CHF</DocumentCurrencyCode></Invoice>").alles).map((zeile) => zeile.wert)).toEqual([
      "Schweizer Franken [Schweizer Franken (CHF)]",
    ]);
  });

  it("nimmt das Zeichen der Währung, ohne eines ihren Code", () => {
    const betrag = (code: string) =>
      zeilen(
        ansicht(
          `<Invoice><DocumentCurrencyCode>${code}</DocumentCurrencyCode><LegalMonetaryTotal><PayableAmount>2.00</PayableAmount></LegalMonetaryTotal></Invoice>`,
        ).alles,
      )[0]?.wert;
    expect(["EUR", "USD", "GBP", "CHF", "?"].map(betrag)).toEqual(["2,00 €", "2,00 $", "2,00 £", "2,00 CHF", "2,00 ?"]);
  });

  it("schreibt eine Anschrift in drei Zeilen", () => {
    const { alles } = ansicht(
      "<Invoice><AccountingCustomerParty><Party><PostalAddress><StreetName>Hafenweg 3</StreetName><AdditionalStreetName>Halle 2</AdditionalStreetName><CityName>Hamburg</CityName><PostalZone>20457</PostalZone><CountrySubentity>Hamburg-Mitte</CountrySubentity><Country><IdentificationCode>DE</IdentificationCode></Country></PostalAddress></Party></AccountingCustomerParty></Invoice>",
    );
    expect(zeilen(alles).map((zeile) => [zeile.name, zeile.wert])).toEqual([
      ["Straße", "Hafenweg 3\nHalle 2"],
      ["PLZ, Ort", "20457 Hamburg, Hamburg-Mitte"],
      ["Land", "Deutschland [Deutschland (DE)]"],
    ]);
  });

  it("schreibt Menge und Einheit in eine Zeile", () => {
    const { alles } = ansicht(
      '<Invoice><InvoiceLine><InvoicedQuantity unitCode="H87">1</InvoicedQuantity><Price><BaseQuantity unitCode="HUR">100</BaseQuantity></Price></InvoiceLine></Invoice>',
    );
    expect(zeilen(alles).map((zeile) => [zeile.name, zeile.wert])).toEqual([
      ["Menge", "1 Stk. [Stück (H87)]"],
      ["Preisbasismenge", "100 Std. [Stunde (HUR)]"],
    ]);
  });

  it("fasst nicht zusammen, wenn Brutto- und Nettopreis je eine Preisbasis nennen", () => {
    const basis = (preis: string) => `<${preis}><ChargeAmount>5.00</ChargeAmount><BasisQuantity unitCode="H87">100</BasisQuantity></${preis}>`;
    const { alles } = ansicht(
      `<CrossIndustryInvoice><SupplyChainTradeTransaction><IncludedSupplyChainTradeLineItem><SpecifiedLineTradeAgreement>${basis("GrossPriceProductTradePrice")}${basis("NetPriceProductTradePrice")}</SpecifiedLineTradeAgreement></IncludedSupplyChainTradeLineItem></SupplyChainTradeTransaction></CrossIndustryInvoice>`,
    );
    const preisbasis = zeilen(alles).filter((zeile) => zeile.bt === "BT-149" || zeile.bt === "BT-150");
    expect(preisbasis.map((zeile) => zeile.wert)).toEqual(["100", "Stk. [Stück (H87)]", "100", "Stk. [Stück (H87)]"]);
  });

  it("stellt den Verwendungszweck zur Zahlung", () => {
    for (const name of ["brutto-980-zugferd.xml", "brutto-980-xrechnung-ubl.xml"]) {
      const { alles } = ansicht(readFileSync(new URL(name, ordner), "utf8"));
      expect(alles.zeilen.map((zeile) => zeile.bt)).not.toContain("BT-83");
      const zahlung = alles.abschnitte.find((abschnitt) => abschnitt.bg === "BG-16");
      expect(zeilen(zahlung!).map((zeile) => zeile.name)).toContain("Verwendungszweck");
    }
  });

  it("zeigt jede Unterlage nur in der Liste der Anhänge, mit Kennung und Beschreibung", () => {
    for (const name of ["unterlagen-zugferd.xml", "unterlagen-xrechnung-ubl.xml"]) {
      const { alles, anhaenge } = ansicht(readFileSync(new URL(name, ordner), "utf8"));
      expect(titel(alles)).not.toContain("Unterlage");
      expect(anhaenge.map((anhang) => [anhang.kennung, anhang.beschreibung, anhang.weitere])).toEqual([
        ["Anlage 1", "Stundennachweis", undefined],
        ["Anlage 2", "Abnahmeprotokoll", undefined],
      ]);
    }
  });

  it("nennt Kontoinhaber, IBAN und BIC in dieser Folge", () => {
    for (const name of ["brutto-980-zugferd.xml", "brutto-980-xrechnung-ubl.xml"]) {
      const zahlung = ansicht(readFileSync(new URL(name, ordner), "utf8")).alles.abschnitte.find((abschnitt) => abschnitt.bg === "BG-16");
      const konto = zahlung?.abschnitte.find((abschnitt) => abschnitt.bg === "BG-17");
      expect(konto?.zeilen.map((zeile) => zeile.bt).slice(0, 3)).toEqual(["BT-85", "BT-84", "BT-86"]);
      expect(zahlung?.zeilen.map((zeile) => zeile.bt)).not.toContain("BT-86");
    }
  });

  it("nennt bei UBL die Steuerart in der Steuerzeile und keine Elementnamen", () => {
    for (const name of ["brutto-980-xrechnung-ubl.xml", "brutto-980-zugferd.xml"]) {
      const alle = zeilen(ansicht(readFileSync(new URL(name, ordner), "utf8")).alles);
      expect(alle.filter((zeile) => zeile.name.includes("›"))).toEqual([]);
      expect(alle.filter((zeile) => zeile.name === "Steuersatz").map((zeile) => zeile.wert)).toContain("19 % [Regelsatz (S) · Umsatzsteuer (VAT)]");
    }
  });

  it("lässt bei einem Nachlass den Schalter weg, den seine Gruppe schon nennt", () => {
    const { alles } = ansicht("<Invoice><AllowanceCharge><ChargeIndicator>false</ChargeIndicator><Amount>1.00</Amount></AllowanceCharge></Invoice>");
    expect(zeilen(alles).map((zeile) => zeile.wert)).toEqual(["1,00"]);
  });

  it("lässt den Schalter auch beim Rabatt auf den Preis einer UBL-Rechnung weg", () => {
    // UBL 2.1 verlangt am Preisnachlass (BT-147, BT-148) ein ChargeIndicator „false“
    const { alles } = ansicht(
      "<Invoice><InvoiceLine><Price><PriceAmount>9.00</PriceAmount><AllowanceCharge><ChargeIndicator>false</ChargeIndicator><Amount>1.00</Amount><BaseAmount>10.00</BaseAmount></AllowanceCharge></Price></InvoiceLine></Invoice>",
    );
    expect(zeilen(alles).map((zeile) => [zeile.name, zeile.wert])).toEqual([
      ["Einzelpreis netto", "9,00"],
      ["Rabatt auf den Preis", "1,00"],
      ["Listenpreis", "10,00"],
    ]);
  });

  it("schreibt Mengen deutsch", () => {
    expect(["12.5", "1.000", "123456.789", "-2"].map((wert) => angabeText("BT-129", wert))).toEqual(["12,5", "1", "123.456,789", "-2"]);
  });

  it("stellt die Umsatzsteuer von UBL zu den Summen", () => {
    const { alles } = ansicht(readFileSync(new URL("brutto-980-xrechnung-ubl.xml", ordner), "utf8"));
    expect(alles.zeilen.map((zeile) => zeile.bt)).not.toContain("BT-110");
    const summen = alles.abschnitte.find((abschnitt) => abschnitt.bg === "BG-22");
    const bts = summen?.zeilen.map((zeile) => zeile.bt) ?? [];
    expect(bts.indexOf("BT-110")).toBe(bts.indexOf("BT-112") - 1);
  });

  it("schreibt die IBAN zum Abgleichen in Vierergruppen", () => {
    expect(angabeText("BT-84", "DE89370400440532013000")).toBe("DE89 3704 0044 0532 0130 00");
    expect(angabeText("BT-84", "1234567")).toBe("1234567");
  });

  it("nennt die Art einer Kennung", () => {
    const { alles } = ansicht(
      '<Invoice><AccountingSupplierParty><Party><EndpointID schemeID="EM">a@example.com</EndpointID><PartyIdentification><ID schemeID="0199">X1</ID></PartyIdentification></Party></AccountingSupplierParty></Invoice>',
    );
    expect(zeilen(alles).map((zeile) => zeile.wert)).toEqual(expect.arrayContaining(["a@example.com · E-Mail [E-Mail (EM)]", "X1 · Art 0199"]));
  });

  it("nennt MINIMUM und BASIC-WL keine E-Rechnung", () => {
    const mit = (profil: string) => ansicht(`<Invoice><CustomizationID>urn:factur-x.eu:1p0:${profil}</CustomizationID></Invoice>`).keineERechnung;
    expect([mit("minimum"), mit("basicwl"), mit("basic")]).toEqual([true, true, false]);
  });

  it("zeigt Anhänge mit Größe und nie als Base64", () => {
    const { alles, anhaenge } = ansicht(
      `<Invoice><AdditionalDocumentReference><ID>A1</ID><DocumentDescription>Nachweis</DocumentDescription><Attachment><EmbeddedDocumentBinaryObject mimeCode="application/pdf" filename="nachweis.pdf">JVBERi0=</EmbeddedDocumentBinaryObject></Attachment></AdditionalDocumentReference></Invoice>`,
    );
    expect(anhaenge).toEqual([{ name: "nachweis.pdf", kennung: "A1", beschreibung: "Nachweis", groesse: 5 }]);
    expect(zeilen(alles).map((zeile) => zeile.wert)).not.toContain("JVBERi0=");
  });

  it("kürzt sehr große Rechnungen und sagt es", () => {
    const { alles, gekuerzt } = ansicht(`<Invoice>${"<Note>x</Note>".repeat(MAX_ANGABEN + 1)}</Invoice>`);
    expect(gekuerzt).toBe(true);
    expect(zeilen(alles)).toHaveLength(MAX_ANGABEN);
  });
});
