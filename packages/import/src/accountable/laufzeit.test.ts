import { laufzeitVerhaeltnis, UNGEWOEHNLICHES_XML } from "@haben/core/laufzeit-vergleich";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { mapAccountableExport } from "./map.ts";
import { readAccountableExport } from "./source.ts";
import type { AccountableExpenseRow } from "./types.ts";
import { readXlsxSheet } from "./xlsx.ts";

/* Ungewöhnlich aufgebaute Dateien im Accountable-Export: gleiches Ergebnis, und nicht viel langsamer als gewöhnliche */

const LEERE_AUSGABE: AccountableExpenseRow = {
  bookingDate: null,
  supplierName: null,
  gross: null,
  net: null,
  tax: null,
  currency: "",
  taxStatus: "",
  taxRate: null,
  code: "",
  codeName: "",
  paid: null,
  paidDate: null,
  documentPresent: null,
  bankMovement: null,
  row: 2,
};

describe("document.xml in Belege.zip", () => {
  const stapel = [
    'EXTF;700;21;"Buchungsstapel";13;20260101000000;;"";"";"";1;1;20250101;4;20250101;20251231;"Test";"";1;0;0;"EUR"',
    "Umsatz;Soll/Haben-Kennzeichen;WKZ Umsatz;Kurs;Basis-Umsatz;WKZ Basis-Umsatz;Konto;Gegenkonto;BU-Schlüssel;Belegdatum;Belegfeld 1",
  ].join("\n");
  const lesen = (dokumente: string, dateien = ["a.pdf"]) =>
    readAccountableExport(
      zipSync(
        {
          "datev_skr03_1/EXTF_Buchungsstapel_2025.csv": strToU8(stapel),
          "Belege.zip": zipSync(
            {
              "document.xml": strToU8(`<archive><content>${dokumente}</content></archive>`),
              ...Object.fromEntries(dateien.map((name) => [name, strToU8("%PDF")])),
            },
            { level: 0 },
          ),
        },
        { level: 0 },
      ),
    );
  const beleg = (zusatz = "") => `<document guid="g1" type="1"><extension xsi:type="File" name="a.pdf"/>${zusatz}</document>`;

  it.each(UNGEWOEHNLICHES_XML)("liest sie mit %s", (_, ungewoehnlich, gewoehnlich) => {
    const { receipts } = lesen(beleg(ungewoehnlich));
    expect(receipts.map(({ guid, name }) => [guid, name])).toEqual([["g1", "a.pdf"]]);
    expect(laufzeitVerhaeltnis(lesen, beleg(ungewoehnlich), beleg(gewoehnlich))).toBeLessThan(10);
  });

  it("liest sie auch dann, wenn zu vielen Belegen die Datei fehlt", () => {
    const dateien = Array.from({ length: 4000 }, (_, i) => `belege/${i}.pdf`);
    const belege = (ordner: string) => dateien.map((_, i) => `<document guid="g${i}"><extension name="${ordner}${i}.pdf"/></document>`).join("");
    const mitDateien = (dokumente: string) => lesen(dokumente, dateien);
    expect(mitDateien(belege("fehlt")).warnings).toHaveLength(4000);
    expect(laufzeitVerhaeltnis(mitDateien, belege("fehlt"), belege("belege/"))).toBeLessThan(10);
  });

  it("ordnet auch viele Ausgaben mit demselben Datum und Betrag zu", () => {
    const export_ = lesen(beleg());
    const ausgaben = (gross: (i: number) => number) => ({
      ...export_,
      expenses: Array.from({ length: 20_000 }, (_, i) => ({ ...LEERE_AUSGABE, bookingDate: "2025-01-06", gross: gross(i) })),
    });
    expect(
      laufzeitVerhaeltnis(
        mapAccountableExport,
        ausgaben(() => 1190),
        ausgaben((i) => i),
      ),
    ).toBeLessThan(10);
  });

  it("findet eine Datei auch im Ordner und nimmt bei gleichem Namen die erste", () => {
    const { receipts } = readAccountableExport(
      zipSync({
        "EXTF_Buchungsstapel_2025.csv": strToU8(stapel),
        "Belege.zip": zipSync({
          "document.xml": strToU8(`<archive><content>${beleg()}</content></archive>`),
          "x/a.pdf": strToU8("eins"),
          "y/a.pdf": strToU8("zwei"),
        }),
      }),
    );
    expect(receipts.map(({ bytes }) => new TextDecoder().decode(bytes))).toEqual(["eins"]);
  });
});

describe("Daten.xlsx", () => {
  const files = (sheetData: string) => ({
    "xl/workbook.xml": strToU8('<workbook xmlns:r="r"><sheets><sheet name="Ausgaben" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId1" Type="t" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet><sheetData>${sheetData}</sheetData></worksheet>`),
  });
  const lesen = (sheetData: string) => readXlsxSheet(files(sheetData), "Ausgaben");
  const zelle = (ref: string, wert: string) => `<c r="${ref}" s="1" t="str"><v>${wert}</v></c>`;
  const zeilen = `<row r="1">${zelle("A1", "Kopf")}</row><row r="2">${zelle("A2", "0490")}</row>`;

  it.each(UNGEWOEHNLICHES_XML)("liest sie mit %s", (_, ungewoehnlich, gewoehnlich) => {
    expect(lesen(`${zeilen}${ungewoehnlich}`)).toEqual([{ Kopf: "0490" }]);
    expect(laufzeitVerhaeltnis(lesen, `${zeilen}${ungewoehnlich}`, `${zeilen}${gewoehnlich}`)).toBeLessThan(10);
  });

  it("übergeht Zellen weit rechts von der Tabelle", () => {
    const weit = `<row r="1">${zelle("A1", "Kopf")}${zelle("ZZZZ1", "weit")}</row><row r="2">${zelle("A2", "0490")}${zelle("CW2", "x")}</row>`;
    expect(lesen(weit)).toEqual([{ Kopf: "0490" }]);
  });

  it("übergeht Leerzeichen am Rand von Blattname, Zelladresse und Zelltyp", () => {
    const blatt = files('<row><c r=" A1 " t=" str "><v>Kopf</v></c></row><row><c r="A2" t="b "><v> 1 </v></c></row>');
    const mappe = strToU8('<workbook xmlns:r="r"><sheets><sheet name="Ausgaben " r:id=" rId1"/></sheets></workbook>');
    expect(readXlsxSheet({ ...blatt, "xl/workbook.xml": mappe }, "Ausgaben")).toEqual([{ Kopf: "TRUE" }]);
  });

  it("behält Leerzeichen zwischen verschieden formatierten Teilen einer Zelle", () => {
    const wert = '<c r="A2" t="inlineStr"><is><r><rPr><b/></rPr><t xml:space="preserve">Hosting </t></r>\n<r><t>März</t></r></is></c>';
    expect(lesen(`<row>${zelle("A1", "Kopf")}</row><row>${wert}</row>`)).toEqual([{ Kopf: "Hosting März" }]);
  });

  it("schneidet Leerzeichen am Rand geteilter Texte ab", () => {
    const blatt = files('<row><c r="A1" t="s"><v>0</v></c></row><row><c r="A2" t="s"><v>1</v></c></row>');
    const texte = strToU8('<sst><si><t xml:space="preserve">Kopf </t></si><si><t> Hosting</t></si></sst>');
    expect(readXlsxSheet({ ...blatt, "xl/sharedStrings.xml": texte }, "Ausgaben")).toEqual([{ Kopf: "Hosting" }]);
  });

  it("liest Text, bei dem Excel Leerzeichen am Rand mit xml:space festhält", () => {
    const kopf = '<c r="A1" t="inlineStr"><is><t xml:space="preserve">Kopf </t></is></c>';
    const wert = '<c r="A2" t="str"><v xml:space="preserve"> Hosting</v></c>';
    expect(lesen(`<row>${kopf}</row><row>${wert}</row>`)).toEqual([{ Kopf: "Hosting" }]);
  });
});
