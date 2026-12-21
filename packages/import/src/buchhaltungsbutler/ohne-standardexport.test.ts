import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { previewBuchhaltungsbutlerExport } from "./parse.ts";
import { BuchhaltungsbutlerError } from "./types.ts";
import type { ExportPart } from "./export-files.ts";

// Umzug nur mit EXTF-Buchungsstapel und Belegen samt document.xml, ohne BB Standardexport

const HEADERS = [
  "Umsatz (ohne Soll/Haben-Kz)",
  "Soll/Haben-Kennzeichen",
  "WKZ Umsatz",
  "Konto",
  "Gegenkonto (ohne BU-Schlüssel)",
  "BU-Schlüssel",
  "Belegdatum",
  "Belegfeld 1",
  "Buchungstext",
  "Beleglink",
  ...Array.from({ length: 16 }, (_, i) => `Beleginfo - ${i % 2 === 0 ? "Art" : "Inhalt"} ${Math.floor(i / 2) + 1}`),
];
const PDF = new TextEncoder().encode("%PDF-1.4\n%%EOF");

interface Row {
  id: string;
  /** Datei im Belegordner, wie sie im Stapel steht */
  original?: string;
  guid?: string;
  date?: string;
}

function kopf(von = "20250101", bis = "20251231"): string[] {
  const f = Array.from({ length: 30 }, () => "");
  Object.assign(f, { 0: "EXTF", 1: "700", 2: "21", 3: "Buchungsstapel", 4: "12", 12: "20250101", 13: "4", 14: von, 15: bis, 21: "EUR", 26: "03" });
  return f;
}

function stapel(rows: Row[], header = kopf()): Uint8Array {
  const lines = [header, HEADERS].map((r) => r.map((f) => `"${f.replaceAll('"', '""')}"`).join(";"));
  for (const row of rows) {
    const info = ["Buchungsnummer", row.id];
    if (row.original) {
      info.push("URL", `https://app.buchhaltungsbutler.de/receipts/view-pdf/${row.id}.pdf`, "Gegenpartei", "Muster GmbH");
      info.push("Rechnungsnummer", `R-${row.id}`, "Betrag", "119,00", "Umsatzsteuer", "19", "Rechnungsdatum", "02.03.2025");
      info.push("Original-Dateiname", row.original);
    }
    const link = row.guid ? `BEDI "${row.guid}"` : "";
    const fields = ["119,00", "H", "EUR", "1200", "4964", "9", row.date ?? "0403", `R-${row.id}`, "Software", link, ...info];
    lines.push(fields.map((f) => `"${f.replaceAll('"', '""')}"`).join(";"));
  }
  return new TextEncoder().encode(lines.join("\r\n"));
}

function manifest(docs: Record<string, string[]>): Uint8Array {
  const body = Object.entries(docs)
    .map(([guid, names]) => `<document guid="${guid}">${names.map((n) => `<extension xsi:type="File" name="${n}"/>`).join("")}</document>`)
    .join("");
  return new TextEncoder().encode(
    `<?xml version="1.0" encoding="UTF-8"?><archive xmlns="http://xml.datev.de/bedi/tps/document/v04.0" generatingSystem="BuchhaltungsButler"><content>${body}</content></archive>`,
  );
}

function parts(datev: Uint8Array, belege: Record<string, Uint8Array>, name = "EXTF_Buchungsstapel.csv"): ExportPart[] {
  return [
    { name, bytes: datev },
    { name: "Belege.zip", bytes: zipSync(belege) },
  ];
}

describe("BuchhaltungsButler ohne BB Standardexport", () => {
  it("liest die Belegdaten aus den Beleginfo-Feldern", () => {
    const preview = previewBuchhaltungsbutlerExport(
      parts(stapel([{ id: "7", original: "rechnung.pdf" }, { id: "8" }]), { "Belege/rechnung.pdf": PDF }),
      "SKR03",
    );
    expect(preview).toMatchObject({ bookings: 2, withoutReceipt: 1, files: 1 });
    expect(preview.vouchers[0]!.voucher).toMatchObject({ number: "R-7", contactName: "Muster GmbH", date: "2025-03-02", gross: 11_900, remark: "Software" });
  });

  it("nimmt einen Stapel mit Jahr im Dateinamen", () => {
    const preview = previewBuchhaltungsbutlerExport(parts(stapel([{ id: "8" }]), {}, "EXTF_Buchungsstapel_2025.csv"), "SKR03");
    expect(preview.bookings).toBe(1);
  });

  it("findet eine Datei mit zerlegtem Umlaut (NFD) unter dem Namen aus dem Stapel (NFC)", () => {
    const name = "Hefter in Grün.pdf";
    const preview = previewBuchhaltungsbutlerExport(parts(stapel([{ id: "7", original: name }]), { [`Belege/${name.normalize("NFD")}`]: PDF }), "SKR03");
    expect(preview.vouchers[0]!.files.map((f) => f.filename)).toEqual([name]);
  });

  it("ordnet über die GUID aus document.xml zu, auch wenn Windows-1252 ein Zeichen als „?“ schreibt", () => {
    const guid = "1738f25f-1dc2-4177-af19-51b8e0c52966";
    const echt = "Weber–Invoice.pdf";
    const preview = previewBuchhaltungsbutlerExport(
      parts(stapel([{ id: "7", original: "Weber?Invoice.pdf", guid }]), {
        "Belege/document.xml": manifest({ [guid]: [echt] }),
        [`Belege/${echt}`]: PDF,
      }),
      "SKR03",
    );
    expect(preview.vouchers[0]!.files.map((f) => f.filename)).toEqual([echt]);
  });

  it("ohne document.xml steht „?“ für genau ein Zeichen, wenn nur eine Datei passt", () => {
    const datev = stapel([{ id: "7", original: "Weber?Invoice.pdf" }]);
    expect(previewBuchhaltungsbutlerExport(parts(datev, { "Belege/Weber–Invoice.pdf": PDF }), "SKR03").files).toBe(1);
    expect(() => previewBuchhaltungsbutlerExport(parts(datev, { "Belege/Weber–Invoice.pdf": PDF, "Belege/Weber—Invoice.pdf": PDF }), "SKR03")).toThrow(
      /PDF fehlt.*Weber\?Invoice\.pdf/,
    );
  });

  it("lässt Belege weg, die document.xml Buchungen außerhalb des Stapels zuordnet", () => {
    const preview = previewBuchhaltungsbutlerExport(
      parts(stapel([{ id: "7", original: "a.pdf", guid: "aaaa" }]), {
        "Belege/document.xml": manifest({ aaaa: ["a.pdf"], bbbb: ["b.pdf"] }),
        "Belege/a.pdf": PDF,
        "Belege/b.pdf": PDF,
      }),
      "SKR03",
    );
    expect(preview.files).toBe(1);
    expect(preview.warnings).toContain("1 Dateien in Belege.zip gehören laut document.xml zu Buchungen außerhalb dieses Stapels und bleiben weg.");
  });

  it.each([
    ["19, 19", 1900],
    // Verschiedene Sätze je Beleg: der Satz der Buchung (BU 9)
    ["19, 0", 1900],
  ])("nimmt bei mehreren Belegen einer Buchung („%s“) einen Steuersatz", (rates, rate) => {
    const datev = new TextDecoder().decode(stapel([{ id: "7", original: "a.pdf, b.pdf" }])).replace('"Umsatzsteuer";"19"', `"Umsatzsteuer";"${rates}"`);
    const preview = previewBuchhaltungsbutlerExport(parts(new TextEncoder().encode(datev), { "Belege/a.pdf": PDF, "Belege/b.pdf": PDF }), "SKR03");
    expect(preview.vouchers[0]!.voucher.taxes).toEqual([{ rate, net: 10_000, tax: 1_900 }]);
  });

  it("lehnt Belegdaten ohne Jahr in einem Stapel über zwei Wirtschaftsjahre ab", () => {
    const datev = stapel([{ id: "8", date: "1809" }], kopf("20250101", "20261231"));
    expect(() => previewBuchhaltungsbutlerExport(parts(datev, {}), "SKR03")).toThrow(/ohne Jahr.*2025-01-01 bis 2026-12-31.*ein Wirtschaftsjahr/);
  });
});

// Angriffe über präparierte Exporte: Die Vorschau läuft synchron im Serverprozess und blockiert ihn, solange sie rechnet.
describe("BuchhaltungsButler-Export aus fremder Hand", () => {
  const dauer = (lauf: () => void) => {
    const start = performance.now();
    try {
      lauf();
    } catch {
      // Nur die Zeit zählt
    }
    return performance.now() - start;
  };
  const kopfXml = `<?xml version="1.0"?><archive xmlns="http://xml.datev.de/bedi/tps/document/v04.0"><content>`;

  it.each([
    ["offene <document>", "<document>".repeat(40_000)],
    ["offene <extension", `<document guid="a">${"<extension ".repeat(30_000)}</document>`],
  ])("liest eine document.xml mit %s in linearer Zeit", (_, body) => {
    const upload = parts(stapel([{ id: "8" }]), { "Belege/document.xml": new TextEncoder().encode(kopfXml + body) });
    expect(dauer(() => previewBuchhaltungsbutlerExport(upload, "SKR03"))).toBeLessThan(1000);
  });

  it("probiert „?“ in einem langen Original-Dateinamen nicht gegen jede Datei und jede Teilliste", () => {
    const belege = Object.fromEntries(Array.from({ length: 800 }, (_, i) => [`Belege/f${i}.pdf`, PDF]));
    const upload = parts(stapel([{ id: "7", original: Array(300).fill("x?").join(",") }]), belege);
    expect(dauer(() => previewBuchhaltungsbutlerExport(upload, "SKR03"))).toBeLessThan(1000);
  });

  it("lehnt eine Zeichenreferenz außerhalb von Unicode als Fehler im Export ab, nicht als Absturz", () => {
    const guid = "aaaa";
    const datev = stapel([{ id: "7", original: "a.pdf", guid }]);
    const belege = { "Belege/document.xml": manifest({ [guid]: ["a&#x110000;.pdf"] }), "Belege/a.pdf": PDF };
    expect(() => previewBuchhaltungsbutlerExport(parts(datev, belege), "SKR03")).toThrow(BuchhaltungsbutlerError);
  });
});
