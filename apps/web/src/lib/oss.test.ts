import { describe, expect, it } from "vitest";
import { mitErlaubtemSatz, type OssKontext, ossWaehlbar, satzAuswahl } from "./oss.ts";

// #3657: One-Stop-Shop im Rechnungseditor

const TAG = "2026-09-20";
const oss = (change: Partial<OssKontext> = {}): OssKontext => ({
  ossSeit: "2026-07-01",
  ossOhneSchwelle: false,
  stand: [{ jahr: 2026, vorjahr: 0, laufend: 900_000 }],
  ...change,
});

describe("ossWaehlbar", () => {
  it("erst mit Teilnahme und über der Schwelle, die Rechnung selbst zählt mit", () => {
    expect(ossWaehlbar(oss(), TAG, 100_000)).toBe(false);
    expect(ossWaehlbar(oss(), TAG, 100_001)).toBe(true);
    expect(ossWaehlbar(oss({ stand: [{ jahr: 2026, vorjahr: 1_000_001, laufend: 0 }] }), TAG, 1)).toBe(true);
    expect(ossWaehlbar(oss({ ossOhneSchwelle: true }), TAG, 1)).toBe(true);
    expect(ossWaehlbar(oss({ ossOhneSchwelle: true }), "2026-06-30", 1)).toBe(false);
    expect(ossWaehlbar(oss({ ossSeit: null, ossOhneSchwelle: true }), TAG, 100_001)).toBe(false);
    expect(ossWaehlbar(null, TAG, 100_001)).toBe(false);
  });
});

describe("Sätze der Positionen", () => {
  const saetze = (lines: { taxRate: number }[]) => lines.map((l) => l.taxRate);

  it("setzt beim Wechsel den Normalsatz des Landes, auch wo der bisherige Satz ein ermäßigter ist", () => {
    const lines = [{ taxRate: 1900 }, { taxRate: 1000 }];
    expect(saetze(mitErlaubtemSatz(lines, "oss_lieferung", "AT", TAG))).toEqual([2000, 2000]);
    // 19 % sind in der Slowakei, 7 % auf Malta ermäßigte Sätze
    expect(saetze(mitErlaubtemSatz(lines, "oss_lieferung", "SK", TAG))).toEqual([2300, 2300]);
    expect(saetze(mitErlaubtemSatz([{ taxRate: 700 }], "oss_leistung", "MT", TAG))).toEqual([1800]);
    expect(saetze(mitErlaubtemSatz(lines, "oss_leistung", undefined, TAG))).toEqual([1900, 1000]);
    expect(saetze(mitErlaubtemSatz([{ taxRate: 2000 }, { taxRate: 700 }], "regulaer", undefined, TAG))).toEqual([1900, 700]);
  });

  it("bietet die Sätze des Verbrauchslands am Leistungstag an, sonst die deutschen", () => {
    const place = { exemption: null, ancillary: null, foreignPlace: { country: "AT", noForeignVat: false }, assetDisposal: false };
    const werte = (...args: Parameters<typeof satzAuswahl>) => satzAuswahl(...args).map((o) => o.value);
    expect(werte("oss_lieferung", place, TAG, 2000)).toEqual(["2000", "1300", "1000", "490"]);
    expect(werte("oss_lieferung", place, "2026-06-30", 490)).toEqual(["2000", "1300", "1000", "490"]);
    expect(satzAuswahl("regulaer", null, TAG, 1900).map((o) => o.label)).toEqual(["19\u00a0%", "7\u00a0%", "0\u00a0%"]);
  });
});
