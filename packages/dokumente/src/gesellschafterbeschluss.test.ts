import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { Gesellschafterbeschluss } from "@haben/core";
import { buildGesellschafterbeschlussPdf, gesellschafterbeschlussPdfData } from "./gesellschafterbeschluss.ts";

const daten: Gesellschafterbeschluss = {
  version: 1,
  year: 2025,
  firma: { name: "Nordlicht GmbH", sitz: "Bremen", registergericht: "Amtsgericht Bremen", registernummer: "HRB 12345 HB" },
  gesellschafter: "Erika Muster",
  ort: "Bremen",
  datum: "2026-06-30",
  fassungDatum: "2026-06-25",
  fassungBezeichnung: "Jahresabschluss mit Bilanz, GuV und Angaben unter der Bilanz",
  abschlussPruefwert: "a".repeat(64),
  bilanzsumme: 2150000,
  jahresergebnis: -100000,
  ergebnisvortrag: -250000,
  neuerVortrag: -350000,
};
describe("Gesellschafterprotokoll", () => {
  it("nennt die bestimmte Abschlussfassung, handelsrechtliche Zahlen und Unterschrift, ohne Selbstentlastung", () => {
    const d = gesellschafterbeschlussPdfData(daten);
    expect(d.feststellung).toContain("vom 25.06.2026");
    expect(d.feststellung).toContain("Jahresfehlbetrag");
    expect(d.verwendung).toContain("3.500,00");
    expect(d.verwendung).toContain("Verlust");
    expect(JSON.stringify(d)).not.toMatch(/Entlastung|steuerlicher Verlust/);
    expect(d.name).toBe("Erika Muster");
  });
  it("druckt den vollständigen Zahlenbezug und erhält alte Vorlagen ohne diesen Prüfwert", () => {
    expect(gesellschafterbeschlussPdfData(daten).referenz).toContain(daten.abschlussPruefwert);
    expect(gesellschafterbeschlussPdfData({ ...daten, abschlussZahlenPruefwert: "b".repeat(64) }).referenz).toContain("b".repeat(64));
  });
  it.each([
    [-350000, "Verlust"],
    [350000, "Gewinn"],
    [0, "0,00"],
  ])("druckt das Ergebnis %i als %s", async (neuerVortrag, wort) => {
    const d = { ...daten, neuerVortrag };
    expect(gesellschafterbeschlussPdfData(d).verwendung).toContain(wort);
    const pdf = await PDFDocument.load(await buildGesellschafterbeschlussPdf(d));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe("Beschluss des Alleingesellschafters 2025");
  });
  it("setzt lange Angaben und Typst-Zeichen als Text ohne Quellcodeausführung", async () => {
    const d = { ...daten, gesellschafter: `#panic("kein Code") ${"Muster ".repeat(20)}`, fassungBezeichnung: "Vollständiger Abschluss ".repeat(8) };
    const pdf = await PDFDocument.load(await buildGesellschafterbeschlussPdf(d));
    expect(pdf.getPageCount()).toBeLessThanOrEqual(2);
  });
});
