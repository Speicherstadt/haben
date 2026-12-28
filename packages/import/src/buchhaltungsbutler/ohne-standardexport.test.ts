import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { type DatevTestkopf, type DatevTestzeile, datevTestdatei, TEST_PDF as PDF } from "../datev-testdatei.ts";
import { type ExportPart, readExportFiles } from "./export-files.ts";
import { previewBuchhaltungsbutlerExport } from "./parse.ts";
import { BuchhaltungsbutlerError } from "./types.ts";

// Export wie heruntergeladen: EXTF-Buchungsstapel und Belege samt document.xml, ohne BB Standardexport

const GUID = "1738f25f-1dc2-4177-af19-51b8e0c52966";
const utf8 = (text: string) => new TextEncoder().encode(text);

/** Buchung mit Beleg; `datei` steht als Original-Dateiname im Stapel */
const mitBeleg = (datei: string, beleglink?: string, saetze = "19"): DatevTestzeile => ({
  nr: "7",
  bu: "9",
  text: "Software",
  beleglink,
  info: {
    URL: "https://bb.example/7.pdf",
    Gegenpartei: "Muster GmbH",
    Rechnungsnummer: "R-7",
    Betrag: "119,00",
    Umsatzsteuer: saetze,
    Rechnungsdatum: "02.03.2025",
    "Original-Dateiname": datei,
  },
});

const documentXml = (docs: Record<string, string>) =>
  utf8(
    `<?xml version="1.0" encoding="UTF-8"?><archive xmlns="http://xml.datev.de/bedi/tps/document/v04.0"><content>${Object.entries(docs)
      .map(([guid, name]) => `<document guid="${guid}"><extension xsi:type="File" name="${name}"/></document>`)
      .join("")}</content></archive>`,
  );

const EXTF = "EXTF_Buchungsstapel.csv";
type Dateien = Record<string, Uint8Array>;
const exportZip = (zeilen: DatevTestzeile[], belege: Dateien, kopf?: DatevTestkopf) => zipSync({ [EXTF]: datevTestdatei(zeilen, kopf), ...belege });
const lesen = (bytes: Uint8Array, name = "export.zip") => previewBuchhaltungsbutlerExport([{ name, bytes }], "SKR03");
const vorschau = (zeilen: DatevTestzeile[], belege: Dateien) => lesen(exportZip(zeilen, belege));
const dateinamen = (preview: ReturnType<typeof lesen>) => preview.vouchers[0]!.files.map((f) => f.filename);

describe("BuchhaltungsButler ohne BB Standardexport", () => {
  it("liest die Belegdaten aus den Beleginfo-Feldern, auch aus einem Stapel mit Jahr im Dateinamen", () => {
    const parts = [
      { name: "EXTF_Buchungsstapel_2025.csv", bytes: datevTestdatei([mitBeleg("rechnung.pdf"), { nr: "8" }]) },
      { name: "Belege.zip", bytes: zipSync({ "Belege/rechnung.pdf": PDF }) },
    ];
    const preview = previewBuchhaltungsbutlerExport(parts, "SKR03");
    expect(preview).toMatchObject({ bookings: 2, withoutReceipt: 1, files: 1 });
    expect(preview.vouchers[0]!.voucher).toMatchObject({ number: "R-7", contactName: "Muster GmbH", date: "2025-03-02", gross: 11_900, remark: "Software" });
  });

  it("nimmt bei verschiedenen Sätzen je Beleg den Satz der Buchung", () => {
    const preview = vorschau([mitBeleg("a.pdf, b.pdf", undefined, "19, 0")], { "Belege/a.pdf": PDF, "Belege/b.pdf": PDF });
    expect(preview.vouchers[0]!.voucher.taxes).toEqual([{ rate: 1900, net: 10_000, tax: 1_900 }]);
  });

  it("findet eine Datei mit zerlegtem Umlaut (NFD) unter dem Namen aus dem Stapel (NFC)", () => {
    const name = "Hefter in Grün.pdf";
    expect(dateinamen(vorschau([mitBeleg(name)], { [`Belege/${name.normalize("NFD")}`]: PDF }))).toEqual([name]);
  });

  it("ordnet über die GUID aus document.xml zu, auch wenn Windows-1252 ein Zeichen als „?“ schreibt", () => {
    const echt = "Weber–Invoice.pdf";
    const belege = { "Belege/document.xml": documentXml({ [GUID]: echt }), [`Belege/${echt}`]: PDF };
    expect(dateinamen(vorschau([mitBeleg("Weber?Invoice.pdf", GUID)], belege))).toEqual([echt]);
  });

  it("ohne document.xml steht „?“ für genau ein Zeichen, wenn nur eine Datei passt", () => {
    const zeilen = [mitBeleg("Weber?Invoice.pdf")];
    expect(vorschau(zeilen, { "Belege/Weber–Invoice.pdf": PDF }).files).toBe(1);
    expect(() => vorschau(zeilen, { "Belege/Weber–Invoice.pdf": PDF, "Belege/Weber—Invoice.pdf": PDF })).toThrow(/PDF fehlt/);
  });

  it("lässt Belege weg, die document.xml Buchungen außerhalb des Stapels zuordnet", () => {
    const belege = { "Belege/document.xml": documentXml({ aaaa: "a.pdf", bbbb: "b.pdf" }), "Belege/a.pdf": PDF, "Belege/b.pdf": PDF };
    expect(vorschau([mitBeleg("a.pdf", "aaaa")], belege).files).toBe(1);
  });
});

describe("Export als eine ZIP", () => {
  const ZEILEN: DatevTestzeile[] = [
    { ...mitBeleg("rechnung.pdf"), datum: "0110", periode: "01102025" },
    { nr: "8", datum: "1402", periode: "14022026" },
  ];
  const BELEGE = { "Belege/rechnung.pdf": PDF };
  const zweiJahre = (belege: Dateien) => exportZip(ZEILEN, belege, { bis: "20261231" });

  it.each<[string, Uint8Array, string?]>([
    ["mit innerer Belege.zip", zweiJahre({ "Belege.zip": zipSync(BELEGE) })],
    ["mit Ordner um alles", zipSync({ [`Export/${EXTF}`]: datevTestdatei(ZEILEN, { bis: "20261231" }), "Export/Belege/rechnung.pdf": PDF })],
    ["die selbst auf Belege.zip endet", zweiJahre(BELEGE), "Buchungen_und_Belege.zip"],
    ["vom Mac gepackt", zweiJahre({ ...BELEGE, "Belege/.DS_Store": PDF, "__MACOSX/Belege/._rechnung.pdf": PDF, "Belege/._rechnung.pdf": PDF })],
  ])("liest beide Jahre aus einer ZIP %s", (_, zip, name) => {
    const preview = lesen(zip, name);
    expect(preview.jahre).toMatchObject([
      { year: 2025, bookings: 1, files: 1 },
      { year: 2026, bookings: 1, files: 0 },
    ]);
    expect(dateinamen(preview)).toEqual(["rechnung.pdf"]);
  });

  it.each<[string, Dateien, RegExp]>([
    ["Ordner Belege und Belege.zip zugleich", { ...BELEGE, "Belege.zip": zipSync(BELEGE) }, /gefunden 2/],
    ["ohne Belege", {}, /gefunden 0/],
    ["ein PDF neben dem Ordner", { ...BELEGE, "lose.pdf": PDF }, /„lose\.pdf“ liegt außerhalb/],
  ])("lehnt %s ab", (_, belege, meldung) => {
    expect(() => lesen(zweiJahre(belege))).toThrow(meldung);
  });

  it("liest Dateinamen in UTF-8, auch wenn das ZIP es nicht vermerkt (macOS)", () => {
    const name = "Büro–Material.pdf";
    const zip = exportZip([mitBeleg(name, GUID)], { "Belege/document.xml": documentXml({ [GUID]: name }), [`Belege/${name}`]: PDF });
    // Bit 11 der Flags (Namen in UTF-8) im lokalen Kopf (Byte 7) und im Verzeichnis (Byte 9) löschen
    for (let i = 0; i < zip.length - 9; i++) {
      if (zip[i] !== 0x50 || zip[i + 1] !== 0x4b) continue;
      if (zip[i + 2] === 3 && zip[i + 3] === 4) zip[i + 7]! &= ~8;
      if (zip[i + 2] === 1 && zip[i + 3] === 2) zip[i + 9]! &= ~8;
    }
    expect(dateinamen(lesen(zip))).toEqual([name]);
  });

  it("liest den Buchungsstapel allein nur, wenn die Belege fehlen dürfen", () => {
    const parts = [{ name: EXTF, bytes: datevTestdatei(ZEILEN, { bis: "20261231" }) }];
    expect(() => previewBuchhaltungsbutlerExport(parts, "SKR03")).toThrow(/gefunden 0/);
    expect(previewBuchhaltungsbutlerExport(parts, "SKR03", { ohneBelege: true })).toMatchObject({ ohneBelege: true, withoutReceipt: 2, vouchers: [] });
  });
});

// Die Vorschau läuft synchron im Serverprozess und blockiert ihn, solange sie rechnet
describe("Export aus fremder Hand", () => {
  const dauer = (lauf: () => void) => {
    const start = performance.now();
    try {
      lauf();
    } catch {
      // Nur die Zeit zählt
    }
    return performance.now() - start;
  };

  it.each([
    ["offenen <document>", "<document>".repeat(40_000)],
    ["offenen <extension", `<document guid="a">${"<extension ".repeat(30_000)}</document>`],
  ])("liest eine document.xml mit %s in linearer Zeit", (_, body) => {
    const xml = utf8(`<?xml version="1.0"?><archive xmlns="http://xml.datev.de/bedi/tps/document/v04.0"><content>${body}`);
    expect(dauer(() => vorschau([{ nr: "8" }], { "Belege/document.xml": xml }))).toBeLessThan(1000);
  });

  it("probiert „?“ in einem langen Original-Dateinamen nicht gegen jede Datei und jede Teilliste", () => {
    const belege = Object.fromEntries(Array.from({ length: 800 }, (_, i) => [`Belege/f${i}.pdf`, PDF]));
    expect(dauer(() => vorschau([mitBeleg(Array(300).fill("x?").join(","))], belege))).toBeLessThan(1000);
  });

  it("prüft lange Dateinamen in linearer Zeit", () => {
    const parts = Array.from({ length: 20 }, (_, i) => ({ name: `extf_${"buchungsstapel_".repeat(4000)}${i}`, bytes: PDF }));
    expect(dauer(() => readExportFiles(parts, undefined, true))).toBeLessThan(500);
  });

  it("lehnt eine Zeichenreferenz außerhalb von Unicode als Fehler im Export ab, nicht als Absturz", () => {
    const belege = { "Belege/document.xml": documentXml({ aaaa: "a&#x110000;.pdf" }), "Belege/a.pdf": PDF };
    expect(() => vorschau([mitBeleg("a.pdf", "aaaa")], belege)).toThrow(BuchhaltungsbutlerError);
  });

  // Jede Ebene und jeder Teil für sich bliebe unter der Grenze
  it("zählt alle Teile und die innere Belege.zip auf ein gemeinsames Entpackbudget", () => {
    const nullen = new Uint8Array(50 * 1024 ** 2);
    expect(() => vorschau([{ nr: "7" }], { "fuell.bin": nullen, "Belege.zip": zipSync({ "gross.pdf": nullen }) })).toThrow(/entpackt viel größer/);
    const parts: ExportPart[] = [
      { name: "a.zip", bytes: exportZip([{}], { "a.bin": nullen }) },
      { name: "b.zip", bytes: zipSync({ "b.bin": nullen }) },
    ];
    expect(() => readExportFiles(parts, undefined, true)).toThrow(/entpackt viel größer/);
  }, 30_000);
});
