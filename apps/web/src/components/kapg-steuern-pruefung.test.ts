import { describe, expect, it } from "vitest";
import { kapgSteuernFehler, type SteuernFormular } from "./kapg-steuern-pruefung.ts";

// #1277: statt „Hebesatz in ganzen Prozent und Verlustvorträge als Betrag eingeben.“ je Feld eine Meldung, mit den Grenzen
// von kapgAngabenSchema und saveKapgAngaben
describe("Prüfung der Angaben zur Körperschaft- und Gewerbesteuer", () => {
  const gut: SteuernFormular = { year: 2026, hebesatz: "400", vortragKst: "", vortragGewst: "", ruecktrag: "" };
  const fehler = (f: Partial<SteuernFormular>) => Object.fromEntries(Object.entries(kapgSteuernFehler({ ...gut, ...f })).filter(([, e]) => e !== null));
  const ganzeProzent = "Hebesatz der Gemeinde muss eine ganze Zahl sein.";

  it("nimmt gültige Angaben an, leere Verlustvorträge gelten als 0", () => {
    expect(fehler({})).toEqual({});
    expect(fehler({ vortragKst: "12.500,00", vortragGewst: "0", ruecktrag: "1000" })).toEqual({});
    expect(Object.keys(kapgSteuernFehler(gut))).toEqual(["hebesatz", "vortragKst", "vortragGewst", "ruecktrag"]);
  });

  it("meldet einen leeren, nicht ganzzahligen oder nicht lesbaren Hebesatz am Hebesatz", () => {
    expect(fehler({ hebesatz: "" })).toEqual({ hebesatz: "Hebesatz der Gemeinde fehlt." });
    expect(fehler({ hebesatz: "400,5" })).toEqual({ hebesatz: ganzeProzent });
    expect(fehler({ hebesatz: "vierhundert" })).toEqual({ hebesatz: ganzeProzent });
  });

  it("nennt den Mindesthebesatz des Jahres wie der Server (§ 16 Abs. 4 Satz 2 GewStG) und die Obergrenze des Schemas", () => {
    expect(fehler({ hebesatz: "199" })).toEqual({ hebesatz: "Hebesatz der Gemeinde muss 2026 mindestens 200 % sein." });
    expect(fehler({ year: 2027, hebesatz: "200" })).toEqual({ hebesatz: "Hebesatz der Gemeinde muss 2027 mindestens 280 % sein." });
    expect(fehler({ year: 2027, hebesatz: "280" })).toEqual({});
    expect(fehler({ hebesatz: "1500" })).toEqual({});
    expect(fehler({ hebesatz: "1501" })).toEqual({ hebesatz: "Hebesatz der Gemeinde darf höchstens 1.500 % sein." });
  });

  it("meldet jeden Verlustvortrag und den Rücktrag am eigenen Feld", () => {
    expect(fehler({ vortragKst: "zehntausend", vortragGewst: "-5,00", ruecktrag: "100.000.000.000,01" })).toEqual({
      vortragKst: "Verlustvortrag Körperschaftsteuer zum 31.12.2025 ist kein gültiger Betrag.",
      vortragGewst: "Gewerbeverlust zum 31.12.2025 muss zwischen 0,00 und 100.000.000.000,00 liegen.",
      ruecktrag: "Verlustrücktrag in die Vorjahre muss zwischen 0,00 und 100.000.000.000,00 liegen.",
    });
  });
});
