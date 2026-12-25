import { readFileSync, readdirSync } from "node:fs";
import { readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";
import { describe, expect, it } from "vitest";
import { angabeText, type ERechnungAbschnitt, type ERechnungZeile, eRechnungAnsicht, MAX_ANGABEN } from "./e-rechnung-ansicht.ts";

const ordner = new URL("../test-fixtures/e-rechnung/", import.meta.url);
const ansicht = (xml: string) => eRechnungAnsicht(readEInvoiceDocument(xml));
const zeilen = (abschnitt: ERechnungAbschnitt): ERechnungZeile[] => [...abschnitt.zeilen, ...abschnitt.abschnitte.flatMap(zeilen)];
const titel = (abschnitt: ERechnungAbschnitt): string[] => [abschnitt.titel, ...abschnitt.abschnitte.flatMap(titel)];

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
  it("stehen mit Namen und Code da, unbekannte wie in der Rechnung", () => {
    const faelle = [
      ["BT-3", "380", "Rechnung (380)"],
      ["BT-81", "58", "SEPA-Überweisung (58)"],
      ["BT-118", "AE", "Steuerschuld beim Leistungsempfänger (AE)"],
      ["BT-130", "H87", "Stück (H87)"],
      ["BT-40", "DE", "Deutschland (DE)"],
      ["BT-5", "EUR", "Euro (EUR)"],
      ["BT-130", "XYZ", "XYZ"],
      ["BT-3", "toString", "toString"],
      ["BT-40", "Deutschland", "Deutschland"],
      ["BT-1", "380", "380"],
    ] as const;
    for (const [term, code, text] of faelle) expect(angabeText(term, code), `${term} ${code}`).toBe(text);
    expect(angabeText(undefined, "VAT", "TypeCode")).toBe("Umsatzsteuer (VAT)");
  });
});

describe("eRechnungAnsicht", () => {
  it.each(readdirSync(ordner).filter((name) => name.endsWith(".xml")))("zeigt jeden Wert aus %s", (name) => {
    const dokument = readEInvoiceDocument(readFileSync(new URL(name, ordner), "utf8"));
    const { alles, prozess } = eRechnungAnsicht(dokument);
    // Zusammengefasste Zeilen tragen ihre Angaben durch „ · “ getrennt
    const werte = [alles, ...prozess].flatMap(zeilen).flatMap((zeile) => [zeile.wert, ...zeile.wert.split(" · ")]);
    const fehlt: string[] = [];
    const pruefen = (element: typeof dokument.root) => {
      const erwartet = element.term === "BT-125" || !element.value ? "" : angabeText(element.term, element.value, element.name);
      if (erwartet && !werte.some((wert) => wert.startsWith(erwartet))) fehlt.push(`${element.name}: ${element.value}`);
      element.children.forEach(pruefen);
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
    expect(steuer.map((zeile) => zeile.wert)).toEqual(Array(2).fill("19 % · Regelsatz (S) · Umsatzsteuer (VAT)"));
    expect(zeilen(alles).map((zeile) => zeile.name)).not.toContain("Steuerart");
    expect(angabeText("BT-119", "7.5")).toBe("7,5 %");
  });

  it("nennt die Art einer Kennung", () => {
    const { alles } = ansicht(
      '<Invoice><AccountingSupplierParty><Party><EndpointID schemeID="EM">a@example.com</EndpointID><PartyIdentification><ID schemeID="0199">X1</ID></PartyIdentification></Party></AccountingSupplierParty></Invoice>',
    );
    expect(zeilen(alles).map((zeile) => zeile.wert)).toEqual(expect.arrayContaining(["a@example.com · E-Mail (EM)", "X1 · Art 0199"]));
  });

  it("nennt MINIMUM und BASIC-WL keine E-Rechnung", () => {
    const mit = (profil: string) => ansicht(`<Invoice><CustomizationID>urn:factur-x.eu:1p0:${profil}</CustomizationID></Invoice>`).keineERechnung;
    expect([mit("minimum"), mit("basicwl"), mit("basic")]).toEqual([true, true, false]);
  });

  it("zeigt Anhänge mit Größe und nie als Base64", () => {
    const { alles, anhaenge } = ansicht(
      `<Invoice><AdditionalDocumentReference><ID>A1</ID><DocumentDescription>Nachweis</DocumentDescription><Attachment><EmbeddedDocumentBinaryObject mimeCode="application/pdf" filename="nachweis.pdf">JVBERi0=</EmbeddedDocumentBinaryObject></Attachment></AdditionalDocumentReference></Invoice>`,
    );
    expect(anhaenge).toEqual([{ name: "nachweis.pdf", beschreibung: "Nachweis", groesse: 5 }]);
    expect(zeilen(alles).map((zeile) => zeile.wert)).not.toContain("JVBERi0=");
  });

  it("kürzt sehr große Rechnungen und sagt es", () => {
    const { alles, gekuerzt } = ansicht(`<Invoice>${"<Note>x</Note>".repeat(MAX_ANGABEN + 1)}</Invoice>`);
    expect(gekuerzt).toBe(true);
    expect(zeilen(alles)).toHaveLength(MAX_ANGABEN);
  });
});
