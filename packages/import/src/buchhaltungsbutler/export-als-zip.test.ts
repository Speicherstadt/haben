import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { readExportFiles } from "./export-files.ts";
import { previewBuchhaltungsbutlerExport } from "./parse.ts";

// Der ganze Export als eine ZIP, wie heruntergeladen: Buchungsstapel und Ordner Belege oder innere Belege.zip

const TITEL = [
  "Umsatz (ohne Soll/Haben-Kz)",
  "Soll/Haben-Kennzeichen",
  "Konto",
  "Gegenkonto (ohne BU-Schlüssel)",
  "BU-Schlüssel",
  "Belegdatum",
  "Beleglink",
  "Beleginfo - Art 1",
  "Beleginfo - Inhalt 1",
  "Datum Zuord. Steuerperiode",
];
const utf8 = (text: string) => new TextEncoder().encode(text);
const PDF = utf8("%PDF-1.4\n%%EOF");
const GUID = "1738f25f-1dc2-4177-af19-51b8e0c52966";

/** Zwei Jahre in einem Stapel, die Buchung des ersten mit Beleg */
function stapel(): Uint8Array {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, { 0: "EXTF", 1: "700", 2: "21", 3: "Buchungsstapel", 4: "12", 12: "20250101", 13: "4", 14: "20250101", 15: "20261231", 26: "03" });
  const zeilen = [
    ["119,00", "H", "1200", "4930", "9", "0110", `BEDI "${GUID}"`, "Buchungsnummer", "1", "01102025"],
    ["119,00", "H", "1200", "4930", "9", "1402", "", "Buchungsnummer", "2", "14022026"],
  ];
  return utf8([kopf, TITEL, ...zeilen].map((r) => r.map((f) => `"${f.replaceAll('"', '""')}"`).join(";")).join("\r\n"));
}

const BELEGE: Record<string, Uint8Array> = {
  "document.xml": utf8(
    `<?xml version="1.0"?><archive xmlns="http://xml.datev.de/bedi/tps/document/v04.0"><content><document guid="${GUID}"><extension xsi:type="File" name="rechnung.pdf"/></document></content></archive>`,
  ),
  "rechnung.pdf": PDF,
};
const imOrdner = (ordner: string, dateien = BELEGE) => Object.fromEntries(Object.entries(dateien).map(([name, bytes]) => [`${ordner}/${name}`, bytes]));
const STAPEL = { "EXTF_Buchungsstapel.csv": stapel() };
const vorschau = (inhalt: Record<string, Uint8Array>, name = "export.zip") => previewBuchhaltungsbutlerExport([{ name, bytes: zipSync(inhalt) }], "SKR03");

describe("BuchhaltungsButler-Export als eine ZIP", () => {
  it.each<[string, Record<string, Uint8Array>, string?]>([
    ["mit Ordner Belege", { ...STAPEL, ...imOrdner("Belege") }],
    ["mit innerer Belege.zip", { ...STAPEL, "Belege.zip": zipSync(imOrdner("Belege")) }],
    ["mit Ordner um alles, Belege als Ordner", { "Export/EXTF_Buchungsstapel.csv": stapel(), ...imOrdner("Export/Belege") }],
    ["mit Ordner um alles, Belege als ZIP", { "Export/EXTF_Buchungsstapel.csv": stapel(), "Export/Belege.zip": zipSync(BELEGE) }],
    ["die selbst auf Belege.zip endet", { ...STAPEL, ...imOrdner("Belege") }, "Buchungen_und_Belege.zip"],
    [
      "vom Mac gepackt",
      { ...STAPEL, ...imOrdner("Belege"), ".DS_Store": PDF, "Belege/.DS_Store": PDF, "__MACOSX/Belege/._rechnung.pdf": PDF, "Belege/._rechnung.pdf": PDF },
    ],
  ])("liest beide Jahre aus einer ZIP %s", (_, inhalt, name) => {
    const preview = vorschau(inhalt, name);
    expect(preview.jahre.map((j) => [j.year, j.bookings, j.files])).toEqual([
      [2025, 1, 1],
      [2026, 1, 0],
    ]);
    expect(preview.vouchers[0]!.files.map((f) => f.filename)).toEqual(["rechnung.pdf"]);
    expect(preview.warnings.filter((w) => w.includes("nicht gelesen"))).toEqual([]);
  });

  it.each<[string, Record<string, Uint8Array>, RegExp]>([
    ["Ordner Belege und Belege.zip zugleich", { ...imOrdner("Belege"), "Belege.zip": zipSync(BELEGE) }, /Belege: erwartet genau.*gefunden 2.*Belege\.zip/],
    ["ohne Belege", {}, /Belege: erwartet genau.*gefunden 0/],
    ["ein PDF ohne PDF-Kopf im Ordner", imOrdner("Belege", { ...BELEGE, "rechnung.pdf": utf8("kein PDF") }), /rechnung\.pdf ist keine PDF-Datei/],
    ["denselben Dateinamen zweimal im Ordner", { ...imOrdner("Belege"), "Belege/alt/rechnung.pdf": PDF }, /„rechnung\.pdf“ kommt mehrfach vor/],
    ["eine fremde Datei im Ordner", { ...imOrdner("Belege"), "Belege/notiz.txt": PDF }, /notiz\.txt“ ist weder/],
    ["ein PDF neben dem Ordner", { ...imOrdner("Belege"), "lose.pdf": PDF }, /„lose\.pdf“ liegt außerhalb/],
  ])("lehnt %s ab", (_, inhalt, meldung) => {
    expect(() => vorschau({ ...STAPEL, ...inhalt })).toThrow(meldung);
  });

  it("liest Dateinamen in UTF-8, auch wenn das ZIP es nicht vermerkt (macOS)", () => {
    const name = "Büro–Material.pdf";
    const manifest = utf8(new TextDecoder().decode(BELEGE["document.xml"]).replace("rechnung.pdf", name));
    const zip = zipSync({ ...STAPEL, "Belege/document.xml": manifest, [`Belege/${name}`]: PDF });
    // Bit 11 der Flags (Namen in UTF-8) im lokalen Kopf (Byte 7) und im Verzeichnis (Byte 9) löschen
    for (let i = 0; i < zip.length - 9; i++) {
      if (zip[i] !== 0x50 || zip[i + 1] !== 0x4b) continue;
      if (zip[i + 2] === 3 && zip[i + 3] === 4) zip[i + 7]! &= ~8;
      if (zip[i + 2] === 1 && zip[i + 3] === 2) zip[i + 9]! &= ~8;
    }
    const preview = previewBuchhaltungsbutlerExport([{ name: "export.zip", bytes: zip }], "SKR03");
    expect(preview.vouchers[0]!.files.map((f) => f.filename)).toEqual([name]);
  });

  it("liest den Buchungsstapel allein nur, wenn die Belege fehlen dürfen", () => {
    const parts = [{ name: "EXTF_Buchungsstapel.csv", bytes: stapel() }];
    expect(() => previewBuchhaltungsbutlerExport(parts, "SKR03")).toThrow(/Belege: erwartet genau.*gefunden 0/);
    const preview = previewBuchhaltungsbutlerExport(parts, "SKR03", { ohneBelege: true });
    expect(preview).toMatchObject({ ohneBelege: true, bookings: 2, withoutReceipt: 2, files: 0, vouchers: [] });
    expect(previewBuchhaltungsbutlerExport([{ name: "export.zip", bytes: zipSync({ ...STAPEL, ...imOrdner("Belege") }) }], "SKR03").ohneBelege).toBe(false);
  });

  it("prüft lange Dateinamen in linearer Zeit", () => {
    const name = `extf_${"buchungsstapel_".repeat(4000)}`;
    const parts = Array.from({ length: 20 }, (_, i) => ({ name: `${name}${i}`, bytes: PDF }));
    const start = performance.now();
    expect(() => readExportFiles(parts, undefined, true)).toThrow(/EXTF-Buchungsstapel: erwartet genau eine Datei, gefunden 0/);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it("nennt Dateien, die es nicht liest", () => {
    expect(vorschau({ ...STAPEL, ...imOrdner("Belege"), "EXTF_DebKred_Stamm.csv": PDF }).warnings).toContain(
      "Aus dem Export nicht gelesen: EXTF_DebKred_Stamm.csv.",
    );
  });

  it("zählt Ordner und innere Belege.zip auf ein gemeinsames Entpackbudget", () => {
    const nullen = new Uint8Array(50 * 1024 ** 2);
    // Jede Ebene für sich bliebe unter der Grenze (64 MiB plus das Zwanzigfache)
    const inhalt = { ...STAPEL, "fuell.bin": nullen, "Belege.zip": zipSync({ "gross.pdf": nullen }) };
    expect(() => vorschau(inhalt)).toThrow(/entpackt viel größer/);
    expect(() => vorschau({ ...STAPEL, "Belege/a.pdf": nullen, "Belege/b.pdf": nullen })).toThrow(/entpackt viel größer/);
  }, 30_000);

  it("zählt mehrere Teile auch ohne übergebenes Budget zusammen", () => {
    const nullen = new Uint8Array(40 * 1024 ** 2);
    const parts = [
      { name: "a.zip", bytes: zipSync({ ...STAPEL, "a.bin": nullen }) },
      { name: "b.zip", bytes: zipSync({ "b.bin": nullen }) },
    ];
    expect(() => readExportFiles(parts, undefined, true)).toThrow(/entpackt viel größer/);
  });
});
