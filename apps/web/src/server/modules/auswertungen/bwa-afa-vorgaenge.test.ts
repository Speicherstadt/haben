import { describe, expect, it } from "vitest";
import { afaJeAnlage, anlagenText } from "./bwa-afa-vorgaenge.ts";
import type { BwaVorgang } from "./bwa.ts";

/*
 * Drilldown der Abschreibungen über mehrere Monate (#1635): je Anlage eine Zeile mit Summe und Zahl der Monate, im
 * Einzelmonat je Anteil. Alle Beträge erfunden.
 */

const vorgang = (datum: string, betrag: number, anlage: BwaVorgang["anlage"], text = ""): BwaVorgang => ({
  datum,
  betrag,
  buchungId: "",
  konto: null,
  buchungsdatum: datum,
  sourceType: "asset",
  sourceId: anlage?.id ?? "m1",
  rechnungId: null,
  belegId: null,
  text,
  anlage,
});

const firmenwagen = { id: "a1", name: "Firmenwagen", ausPlan: true, verteilung: "anteilig" as const };
const monatsende = (m: number) => new Date(Date.UTC(2025, m, 0)).toISOString().slice(0, 10);
// Firmenwagen ab Februar 500 €, im Dezember 400 € weniger herabgesetzt; MacBook voll im März; Drucker im Mai entnommen;
// von Hand gebuchte AfA ohne Anlage
const jahr: BwaVorgang[] = [
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => vorgang(monatsende(m), 50_000, firmenwagen, "Firmenwagen · anteilig")),
  vorgang("2025-12-31", -40_000, { ...firmenwagen, verteilung: "abweichung" }, "Firmenwagen · Abweichung der Jahres-AfA"),
  vorgang("2025-03-31", 240_000, { id: "a2", name: "MacBook", ausPlan: true, verteilung: "voll" }, "MacBook · voll im Anschaffungsmonat"),
  vorgang("2025-04-30", 2_000, { id: "a3", name: "Drucker", ausPlan: true, verteilung: "anteilig" }, "Drucker · anteilig"),
  vorgang("2025-05-20", 1_000, { id: "a3", name: "Drucker", ausPlan: true, verteilung: "anteilig" }, "Drucker · anteilig"),
  vorgang("2025-05-20", 110_000, { id: "a3", name: "Drucker", ausPlan: true }, "Drucker · laut Anlagenverzeichnis"),
  vorgang("2025-06-15", 12_300, null),
  vorgang("2025-12-31", 3_000, { id: "a4", name: "Kamera", ausPlan: false }, "Kamera"),
];
const summe = (v: readonly BwaVorgang[]) => v.reduce((s, x) => s + x.betrag, 0);

describe("afaJeAnlage", () => {
  it("über das Jahr je Anlage eine Zeile mit Summe und Zahl der Monate; die Summe bleibt", () => {
    const zeilen = afaJeAnlage(jahr, { von: "2025-01-01", bis: "2025-12-31" });
    expect(summe(zeilen)).toBe(summe(jahr));
    const wagen = zeilen.find((v) => v.text === "Firmenwagen · 11\u00a0Monate anteilig");
    expect(wagen).toMatchObject({ datum: "2025-02-28", betrag: 550_000, monate: { von: "2025-02-01", bis: "2025-12-31" }, anlage: firmenwagen });
    expect(zeilen.find((v) => v.text === "Drucker · 2\u00a0Monate anteilig")).toMatchObject({
      betrag: 3_000,
      monate: { von: "2025-04-01", bis: "2025-05-20" },
    });
    // Voll im Anschaffungsmonat: ein Anteil, mit seinem Tag
    const macbook = zeilen.find((v) => v.anlage?.name === "MacBook");
    expect([macbook?.text, macbook?.datum, macbook?.monate]).toEqual(["MacBook · voll im Anschaffungsmonat", "2025-03-31", undefined]);
    // Abweichung, Restbuchwert, von Hand gebuchte und gebuchte AfA bleiben eigene Zeilen
    expect(zeilen.filter((v) => !v.monate && v.anlage?.verteilung !== "voll").map((v) => [v.datum, v.betrag])).toEqual([
      ["2025-05-20", 110_000],
      ["2025-06-15", 12_300],
      ["2025-12-31", -40_000],
      ["2025-12-31", 3_000],
    ]);
    expect(zeilen).toHaveLength(7);
  });

  it("ein Anteil in einem Zeitraum über mehrere Monate heißt „1 Monat anteilig“", () => {
    const [zeile] = afaJeAnlage([jahr[0]!], { von: "2025-01-01", bis: "2025-03-31" });
    expect([zeile?.text, zeile?.monate]).toEqual(["Firmenwagen · 1\u00a0Monat anteilig", undefined]);
  });

  it("Elektro-AfA über den Jahreswechsel: voll im Anschaffungsmonat und die Anteile des Folgejahrs getrennt", () => {
    const elektro = { id: "a5", name: "E-Transporter", ausPlan: true };
    const zeilen = afaJeAnlage(
      [
        vorgang("2025-12-31", 3_000_000, { ...elektro, verteilung: "voll" }),
        vorgang("2026-01-31", 33_333, { ...elektro, verteilung: "anteilig" }),
        vorgang("2026-02-28", 33_333, { ...elektro, verteilung: "anteilig" }),
      ],
      { von: "2025-12-01", bis: "2026-02-28" },
    );
    expect(zeilen.map((v) => [v.text, v.betrag])).toEqual([
      ["E-Transporter · voll im Anschaffungsmonat", 3_000_000],
      ["E-Transporter · 2\u00a0Monate anteilig", 66_666],
    ]);
  });

  it("im Einzelmonat je Anteil wie bisher, auch ein freier Zeitraum innerhalb eines Monats", () => {
    const maerz = jahr.filter((v) => v.datum.startsWith("2025-03"));
    expect(afaJeAnlage(maerz, { von: "2025-03-01", bis: "2025-03-31" })).toEqual(maerz);
    expect(afaJeAnlage(maerz, { von: "2025-03-10", bis: "2025-03-31" })).toEqual(maerz);
  });
});

describe("anlagenText", () => {
  it("gebuchte AfA nur mit dem Namen, ohne Buchung mit Verteilung oder „laut Anlagenverzeichnis“", () => {
    const kamera = { id: "a4", name: "Kamera" };
    expect(anlagenText({ ...kamera, ausPlan: false })).toBe("Kamera");
    expect(anlagenText({ ...kamera, ausPlan: true })).toBe("Kamera · laut Anlagenverzeichnis");
    expect(anlagenText({ ...kamera, ausPlan: true, verteilung: "abweichung" })).toBe("Kamera · Abweichung der Jahres-AfA");
  });
});
