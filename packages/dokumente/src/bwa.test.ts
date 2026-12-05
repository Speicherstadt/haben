import type { BwaExport } from "@haben/core";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildBwaPdf, bwaPdfData } from "./bwa.ts";
import { lesbar } from "./test-pdf.ts";

/* BWA als PDF (#1635): quer auf A4 oder A3, Tabelle wie die Seite, Kontennachweis ab neuer Seite. Alle Daten sind erfunden. */

const beispiel: BwaExport = {
  form: "form01",
  firma: "Nordlicht Software GmbH",
  kontenrahmen: "SKR04",
  versteuerung: "soll",
  zeitraum: { von: "2026-03-01", bis: "2026-03-31" },
  kumuliert: { von: "2026-01-01", bis: "2026-03-31" },
  vergleichArt: "vorjahr",
  vergleich: { von: "2025-03-01", bis: "2025-03-31" },
  vergleichKumuliert: { von: "2025-01-01", bis: "2025-03-31" },
  stand: "2026-04-03",
  zeilen: [
    {
      key: "umsatzerloese",
      label: "Umsatzerlöse",
      art: "zeile",
      betrag: 1_200_000,
      kumuliert: 3_000_000,
      vergleich: 1_000_000,
      vergleichKumuliert: 2_500_000,
      abweichung: { betrag: 200_000, prozent: 2_000 },
      anteil: 10_000,
    },
    {
      key: "bestandsveraenderungen",
      label: "Bestandsveränderungen",
      art: "zeile",
      betrag: 0,
      kumuliert: 0,
      vergleich: 0,
      vergleichKumuliert: 0,
      abweichung: { betrag: 0, prozent: null },
      anteil: 0,
    },
    {
      key: "gesamtleistung",
      label: "Gesamtleistung",
      art: "summe",
      betrag: 1_200_000,
      kumuliert: 3_000_000,
      vergleich: 1_000_000,
      vergleichKumuliert: 2_500_000,
      abweichung: { betrag: 200_000, prozent: 2_000 },
      anteil: 10_000,
    },
  ],
  leer: false,
  kennzahlen: {
    zeitraum: [{ key: "rohertragsquote", label: "Rohertragsquote", erklaerung: "Rohertrag in % der Gesamtleistung", wert: 8_750 }],
    vergleich: [{ key: "rohertragsquote", label: "Rohertragsquote", erklaerung: "Rohertrag in % der Gesamtleistung", wert: 9_000 }],
  },
  unvollstaendig: [],
  afaAnteilig: true,
  nachweis: [
    {
      key: "abschreibungen",
      label: "Abschreibungen",
      posten: [{ konto: "6220", bezeichnung: "Abschreibungen auf Sachanlagen", betrag: 9_230 }],
      davon: [{ konto: null, bezeichnung: "Kamera", betrag: 5_000, vermerk: "anteilig" }],
    },
  ],
};

describe("BWA als PDF", () => {
  it("Tabelle wie auf der Seite: leere Zeilen fehlen, Beträge in Euro, Anteil und Abweichung in Prozent", () => {
    const data = bwaPdfData(beispiel, "a4");
    expect(data.spalten).toEqual(["Position", "Mär 2026", "Anteil", "Mär 2025", "Abweichung", "in %", "Kumuliert Q1/2026", "Kumuliert Q1/2025"]);
    expect(data.zeilen).toEqual([
      { art: "zeile", zellen: ["Umsatzerlöse", "12.000,00", "100,0 %", "10.000,00", "2.000,00", "+20,0 %", "30.000,00", "25.000,00"] },
      { art: "summe", zellen: ["Gesamtleistung", "12.000,00", "100,0 %", "10.000,00", "2.000,00", "+20,0 %", "30.000,00", "25.000,00"] },
    ]);
    expect(data.kennzahlen).toEqual([
      { label: "Rohertragsquote", wert: "87,5 %", vergleich: "Mär 2025: 90,0 %", erklaerung: "Rohertrag in % der Gesamtleistung" },
    ]);
    expect(data.hinweise).toEqual(["Abschreibungen anteilig aus dem Anlagenverzeichnis; gebucht wird zum Jahresende."]);
    expect(data.kopf.find((k) => k.label === "Firma")?.wert).toBe("Nordlicht Software GmbH");
  });

  it("Kontennachweis: Konten mit Summe der Zeile, darunter die Anlagen mit „davon“ und Vermerk", () => {
    const { nachweis, nachweisTitel } = bwaPdfData(beispiel, "a4");
    expect(nachweisTitel).toBe("Kontennachweis März 2026");
    expect(nachweis).toEqual([
      {
        label: "Abschreibungen",
        summe: "92,30",
        posten: [
          ["6220", "Abschreibungen auf Sachanlagen", "", "92,30"],
          ["", "davon Kamera", "anteilig", "50,00"],
        ],
      },
    ]);
    expect(bwaPdfData({ ...beispiel, nachweis: [] }, "a4").nachweisLeer).toBe("Keine Beträge im Zeitraum.");
  });

  it("ohne Vergleich ohne dessen Spalten und ohne Wert unter den Kennzahlen", () => {
    const data = bwaPdfData(
      { ...beispiel, vergleichArt: "keiner", vergleich: null, vergleichKumuliert: null, kennzahlen: { ...beispiel.kennzahlen, vergleich: null } },
      "a4",
    );
    expect(data.spalten).toEqual(["Position", "Mär 2026", "Anteil", "Kumuliert Q1/2026"]);
    expect(data.zeilen[0]?.zellen).toHaveLength(4);
    expect(data.kennzahlen[0]?.vergleich).toBeNull();
  });

  it.each([
    ["a4", 842, 595],
    ["a3", 1191, 842],
  ] as const)("quer auf %s, der Kontennachweis ab einer neuen Seite", async (papier, breite, hoehe) => {
    const pdf = await PDFDocument.load(buildBwaPdf(beispiel, papier));
    const groesse = pdf.getPage(0).getSize();
    expect([Math.round(groesse.width), Math.round(groesse.height)]).toEqual([breite, hoehe]);
    expect(pdf.getPageCount()).toBe(2);
  });

  it("A3 setzt die Schrift größer", () => {
    expect([bwaPdfData(beispiel, "a4").schrift, bwaPdfData(beispiel, "a3").schrift]).toEqual([8, 11]);
  });

  it("Titel und Untertitel aus einer Zeile zusammen als Überschrift H1, der Titel mit Firma im Fenster (#2399, #2497)", async () => {
    const { title, untertitel, docTitle } = bwaPdfData(beispiel, "a4");
    expect(docTitle).toBe("BWA März 2026 Nordlicht Software GmbH");
    const { h1, fenstertitel } = await lesbar(buildBwaPdf(beispiel));
    expect(fenstertitel).toBe(true);
    expect(h1.map((text) => text.replace(/\s+/g, " "))).toEqual([`${title} ${untertitel}`]);
  });
});
