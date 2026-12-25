import { describe, expect, it } from "vitest";
import { ASSET_KINDS } from "./afa.ts";
import { AFA_NR_COMPUTER, AFA_TABELLE } from "./afa-tabelle.ts";

/* Amtliche AfA-Tabelle AV (#2162): BMF-Schreiben vom 15.12.2000, BStBl I 2000, 1532 */

const jahre = (nr: string) => AFA_TABELLE.find((e) => e.nr === nr)?.jahre;

describe("AfA-Tabelle für die allgemein verwendbaren Anlagegüter", () => {
  it.each([
    ["3.1.6", 20],
    ["3.10.7", 20],
    ["4.2.1", 6],
    ["4.2.2", 7],
    ["4.2.3", 9],
    ["4.2.6", 11],
    ["5.3.1", 16],
    ["5.3.2", 8],
    ["6.1", 14],
    ["6.13.2.2", 5],
    ["6.14.3.2", 3],
    ["6.15", 13],
    ["6.19.2", 23],
    ["7.12", 10],
  ])("Position %s: %i Jahre", (nr, soll) => {
    expect(jahre(nr)).toBe(soll);
  });

  it("enthält alle 170 Positionen der Abschnitte 3 bis 7, jede einmal und in der Folge der Tabelle", () => {
    const nummern = AFA_TABELLE.map((e) => e.nr);
    expect(nummern).toHaveLength(170);
    expect(new Set(nummern).size).toBe(170);
    expect([...nummern].sort((a, b) => a.localeCompare(b, "de", { numeric: true }))).toEqual(nummern);
  });

  it("nennt keine unbeweglichen Wirtschaftsgüter: Abschnitte 1 und 2 der Tabelle fehlen", () => {
    expect(AFA_TABELLE.filter((e) => /^[12]\./.test(e.nr))).toEqual([]);
  });

  it("die Vorschläge je Art für Fahrzeug und Büromöbel stehen so in der Tabelle, der für Computer ist kürzer", () => {
    expect(ASSET_KINDS.kfz.usefulLifeYears).toBe(jahre("4.2.1"));
    expect(ASSET_KINDS.buero.usefulLifeYears).toBe(jahre("6.15"));
    expect(ASSET_KINDS.edv.usefulLifeYears).toBe(1);
    expect(jahre(AFA_NR_COMPUTER)).toBe(3);
  });
});
