import { readdirSync, readFileSync } from "node:fs";
import { readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";
import { describe, expect, it } from "vitest";
import { type ERechnungAbschnitt, type ERechnungZeile, eRechnungAnsicht } from "./e-rechnung-ansicht.ts";
import { verschlankt } from "./e-rechnung-kompakt.ts";
import { codeTeile } from "./e-rechnung-marke.ts";

const ordner = new URL("../test-fixtures/e-rechnung/", import.meta.url);
const lesen = (name: string) => readFileSync(new URL(name, ordner), "utf8");
const ansicht = (xml: string) => eRechnungAnsicht(readEInvoiceDocument(xml));
const gruppe = (xml: string, bg: string) => verschlankt(ansicht(xml)).alles.abschnitte.find((abschnitt) => abschnitt.bg === bg);

/** Ein Code als „gelesen [Tooltip]“ */
const lesbar = (wert: string) =>
  codeTeile(wert)
    .map((teil) => (teil.tooltip ? `${teil.text} [${teil.tooltip}]` : teil.text))
    .join("");

/** Jede Zeichenkette, die die Darstellung zeigt */
function texte(wert: unknown, schluessel = ""): string[] {
  if (typeof wert === "string") return schluessel === "bt" || schluessel === "bg" ? [] : [wert];
  if (wert === null || typeof wert !== "object") return [];
  return Object.entries(wert).flatMap(([name, inneres]) => texte(inneres, name));
}

describe("verschlankt", () => {
  it.each(readdirSync(ordner).filter((name) => name.endsWith(".xml")))("verliert aus %s keinen Wert", (name) => {
    const voll = ansicht(lesen(name));
    const gezeigt = texte(verschlankt(voll)).join("\n");
    // Jeder Teil jeder Angabe steht noch da, jeder Code wenigstens im Tooltip
    const teile = (zeile: ERechnungZeile) =>
      codeTeile(zeile.wert)
        .flatMap((teil) => (teil.tooltip ?? teil.text).split(/ · |\n/))
        .map((teil) => teil.trim().replace(/^·\s*/, ""))
        .filter((teil) => teil !== "" && teil !== "·");
    const angaben = (abschnitt: ERechnungAbschnitt): string[] => [...abschnitt.zeilen.flatMap(teile), ...abschnitt.abschnitte.flatMap(angaben)];
    const fehlt = [voll.alles, ...voll.prozess].flatMap(angaben).filter((wert) => !gezeigt.includes(wert));
    expect(fehlt).toEqual([]);
  });

  it.each(["unterlagen-zugferd.xml", "unterlagen-xrechnung-cii.xml", "unterlagen-xrechnung-ubl.xml"])("zeigt %s als Tabelle und Anschriftenblock", (name) => {
    expect(gruppe(lesen(name), "BG-25")?.positionen?.map((p) => [p.nummer, p.name, lesbar(p.rechnung), p.betrag])).toEqual([
      ["1", "Softwareentwicklung September", "152 Std. [Stunde (HUR)] × 95,00 € · 19 % [Regelsatz (S) · Umsatzsteuer (VAT)]", "14.440,00 €"],
      ["2", "Reisekosten Hamburg", "1 Psch. [pauschal (LS)] × 189,90 € · 19 % [Regelsatz (S) · Umsatzsteuer (VAT)]", "189,90 €"],
    ]);
    const verkaeufer = gruppe(lesen(name), "BG-4");
    expect(verkaeufer?.kurz).toBe("Erika Mustermann");
    expect(verkaeufer?.text?.slice(0, 2).map(lesbar)).toEqual(["Erika Mustermann", "Lindenstraße 12, 10969 Berlin, Deutschland [Deutschland (DE)]"]);
    // Telefon, E-Mail und Steuernummern je in einer eigenen Zeile
    // UBL nennt bei Steuernummern keinen Code, CII schon
    for (const zeile of [
      /^\+49 30 1234567$/,
      /^rechnung@mustermann\.example \[E-Mail \(EM\)\]$/,
      /^USt-IdNr\.( \[USt-IdNr\. \(VA\)\])? DE123456789$/,
      /^Steuernummer( \[Steuernummer \(FC\)\])? 13\/345\/67890$/,
    ]) {
      expect(verkaeufer?.text?.map(lesbar)).toContainEqual(expect.stringMatching(zeile));
    }
  });

  it.each(["unterlagen-zugferd.xml", "unterlagen-xrechnung-ubl.xml"])("rechnet in %s die Steuer in die Summen, gleiche Beträge einmal", (name) => {
    expect(gruppe(lesen(name), "BG-22")?.zeilen.map((zeile) => [lesbar(zeile.name), zeile.wert])).toEqual([
      ["Netto", "14.629,90 €"],
      ["Umsatzsteuer 19 % [Regelsatz (S) · Umsatzsteuer (VAT)]", "2.779,68 €"],
      ["Gesamt", "17.409,58 €"],
    ]);
    expect(gruppe(lesen(name), "BG-23")).toBeUndefined();
  });

  it.each(["unterlagen-zugferd.xml", "unterlagen-xrechnung-cii.xml", "unterlagen-xrechnung-ubl.xml"])(
    "nennt in %s den Abrechnungszeitraum als Zeile vor der Fälligkeit",
    (name) => {
      const { alles } = verschlankt(ansicht(lesen(name)));
      const faellig = alles.zeilen.findIndex((zeile) => zeile.bt === "BT-9");
      expect(alles.zeilen[faellig - 1]).toMatchObject({ name: "Abrechnungszeitraum", wert: "01.09.2026 – 30.09.2026" });
      expect(JSON.stringify(alles.abschnitte)).not.toContain("BG-14");
    },
  );

  it("nennt eine Lieferanschrift wie beim Käufer nicht noch einmal", () => {
    const lieferung = gruppe(lesen("unterlagen-zugferd.xml"), "BG-13");
    expect([lieferung?.kurz, lieferung?.text]).toEqual(["wie Käufer", ["Lieferanschrift wie beim Käufer"]]);
  });

  const cii = (zusatz: string) =>
    `<PostalTradeAddress><PostcodeCode>20095</PostcodeCode><LineOne>Markt 12</LineOne><LineTwo>${zusatz}</LineTwo><CityName>Hamburg</CityName><CountryID>DE</CountryID></PostalTradeAddress>`;
  const ubl = (zusatz: string) =>
    `<StreetName>Markt 12</StreetName><AdditionalStreetName>${zusatz}</AdditionalStreetName><CityName>Hamburg</CityName><PostalZone>20095</PostalZone><Country><IdentificationCode>DE</IdentificationCode></Country>`;
  it.each([
    [
      "CII",
      `<CrossIndustryInvoice><SupplyChainTradeTransaction><ApplicableHeaderTradeAgreement><BuyerTradeParty>${cii("Einkauf")}</BuyerTradeParty></ApplicableHeaderTradeAgreement><ApplicableHeaderTradeDelivery><ShipToTradeParty>${cii("Warenannahme")}</ShipToTradeParty></ApplicableHeaderTradeDelivery></SupplyChainTradeTransaction></CrossIndustryInvoice>`,
    ],
    [
      "UBL",
      `<Invoice><AccountingCustomerParty><Party><PostalAddress>${ubl("Einkauf")}</PostalAddress></Party></AccountingCustomerParty><Delivery><DeliveryLocation><Address>${ubl("Warenannahme")}</Address></DeliveryLocation></Delivery></Invoice>`,
    ],
  ])("fasst eine Lieferanschrift aus %s mit anderer zweiter Adresszeile nicht als „wie Käufer“ zusammen", (_, xml) => {
    expect(gruppe(xml, "BG-13")?.kurz).toContain("Markt 12, Warenannahme, 20095 Hamburg");
  });

  it("nennt in der Rechenzeile die Preisbasismenge, sonst ginge sie nicht auf", () => {
    const xml =
      '<Invoice><InvoiceLine><InvoicedQuantity unitCode="H87">1000</InvoicedQuantity><LineExtensionAmount>50.00</LineExtensionAmount><Price><PriceAmount>5.00</PriceAmount><BaseQuantity unitCode="H87">100</BaseQuantity></Price></InvoiceLine></Invoice>';
    const position = gruppe(xml, "BG-25")?.positionen?.[0];
    expect(lesbar(position?.rechnung ?? "")).toBe("1.000 Stk. [Stück (H87)] × 5,00 je 100 Stk. [Stück (H87)]");
    expect(position?.weitere).toEqual([]);
  });

  const mitPreis = (preis: string) =>
    `<Invoice><InvoiceLine><InvoicedQuantity unitCode="H87">2</InvoicedQuantity><Price>${preis}</Price></InvoiceLine></Invoice>`;
  const rechenzeile = (xml: string) => lesbar(gruppe(xml, "BG-25")?.positionen?.[0]?.rechnung ?? "");

  it("lässt die Preisbasis 1 aus der Rechenzeile und nennt ohne Preis keine", () => {
    expect(rechenzeile(mitPreis("<PriceAmount>5.00</PriceAmount><BaseQuantity>1</BaseQuantity>"))).not.toContain(" je ");
    expect(rechenzeile(mitPreis("<BaseQuantity>100</BaseQuantity>"))).not.toContain("undefined");
  });

  it("nennt eine Preisbasis einmal, die Brutto- und Nettopreis beide nennen", () => {
    const basis = (preis: string) => `<${preis}><ChargeAmount>5.00</ChargeAmount><BasisQuantity unitCode="H87">100</BasisQuantity></${preis}>`;
    const xml = `<CrossIndustryInvoice><SupplyChainTradeTransaction><IncludedSupplyChainTradeLineItem><SpecifiedLineTradeAgreement>${basis("GrossPriceProductTradePrice")}${basis("NetPriceProductTradePrice")}</SpecifiedLineTradeAgreement></IncludedSupplyChainTradeLineItem></SupplyChainTradeTransaction></CrossIndustryInvoice>`;
    expect(rechenzeile(xml)).toContain("je 100 Stk. [Stück (H87)]");
    expect(gruppe(xml, "BG-25")?.positionen?.[0]?.weitere.join()).not.toContain("Preisbasis");
  });

  it("schreibt Nachlass und Zuschlag an der Position als Satz: Betrag, Prozent vom Grundbetrag, Grund", () => {
    const posten = (zuschlag: boolean, teile: string) => `<AllowanceCharge><ChargeIndicator>${zuschlag}</ChargeIndicator>${teile}</AllowanceCharge>`;
    const nachlass = posten(
      false,
      "<AllowanceChargeReasonCode>95</AllowanceChargeReasonCode><AllowanceChargeReason>Rabatt</AllowanceChargeReason><MultiplierFactorNumeric>15</MultiplierFactorNumeric><Amount>180.00</Amount><BaseAmount>1200.00</BaseAmount>",
    );
    const xml = `<Invoice><InvoiceLine>${nachlass}${posten(true, "<Amount>5.00</Amount>")}</InvoiceLine></Invoice>`;
    expect(gruppe(xml, "BG-25")?.positionen?.[0]?.weitere.map(lesbar)).toEqual([
      "Nachlass 180,00 (15 % auf 1.200,00) · Rabatt · Code des Grunds 95",
      "Zuschlag 5,00",
    ]);
  });

  it("nennt einen Nachlass an der Position nur einmal beim Namen", () => {
    const xml = readFileSync(new URL("../test-fixtures/e-rechnung/rabatt-brutto-zugferd.xml", import.meta.url), "utf8");
    const weitere = gruppe(xml, "BG-25")?.positionen?.flatMap((position) => position.weitere) ?? [];
    expect(weitere.filter((zeile) => zeile.startsWith("Nachlass "))).not.toEqual([]);
    expect(weitere.join("\n")).not.toContain("Nachlass: Nachlass:");
  });

  it("nennt beim Verkäufer den Rechtsnamen vor dem Handelsnamen, auch wenn UBL ihn später nennt", () => {
    const voll = ansicht(lesen("unterlagen-xrechnung-ubl.xml"));
    const zeilen = [
      { name: "Handelsname", wert: "Muster Laden", bt: "BT-28" },
      { name: "Name", wert: "Erika Mustermann", bt: "BT-27" },
    ];
    voll.alles = { ...voll.alles, abschnitte: [{ titel: "Verkäufer", bg: "BG-4", zeilen, abschnitte: [] }] };
    const verkaeufer = verschlankt(voll).alles.abschnitte[0];
    expect([verkaeufer?.kurz, verkaeufer?.text]).toEqual(["Erika Mustermann", ["Erika Mustermann", "Muster Laden"]]);
  });
});
