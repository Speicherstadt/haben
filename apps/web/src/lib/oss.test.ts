import { ossBelegProbleme } from "@haben/core";
import { describe, expect, it } from "vitest";
import { mitErlaubtemSatz, type OssKontext, ossWahl, satzAuswahl } from "./oss.ts";

// #3657: One-Stop-Shop im Rechnungseditor

const TAG = "2026-09-20";
const oss = (change: Partial<OssKontext> = {}): OssKontext => ({
  ossSeit: "2026-07-01",
  ossOhneSchwelle: false,
  stand: [{ jahr: 2026, vorjahr: 0, laufend: 900_000 }],
  ...change,
});

const RECHNUNG = { leistungstag: TAG, netto: 100_001, variant: null, currency: "EUR" };
const wahl = (firma: OssKontext | null, rechnung: Partial<typeof RECHNUNG> | { variant: string } = {}) => ossWahl(firma, { ...RECHNUNG, ...rechnung });

describe("ossWahl", () => {
  it("erst mit Teilnahme und über der Schwelle, die Rechnung selbst zählt mit; sonst mit dem Grund", () => {
    expect(wahl(oss()).gesperrt).toBeNull();
    expect(wahl(oss({ stand: [{ jahr: 2026, vorjahr: 1_000_001, laufend: 0 }] }), { netto: 1 }).gesperrt).toBeNull();
    expect(wahl(oss({ ossOhneSchwelle: true }), { netto: 1 })).toMatchObject({ gesperrt: null, verzicht: true });
    expect(wahl(oss(), { netto: 100_000 }).gesperrt).toMatch(/^Unter der Schwelle von 10\.000 €/);
    expect(wahl(oss({ ossOhneSchwelle: true }), { leistungstag: "2026-06-30" })).toMatchObject({
      gesperrt: "Am One-Stop-Shop nimmst du erst seit 01.07.2026 teil; die Leistung liegt davor",
      verzicht: false,
    });
    for (const firma of [null, oss({ ossSeit: null, ossOhneSchwelle: true })])
      expect(wahl(firma).gesperrt).toMatch(/^Trag zuerst unter Einstellungen › Firma ein/);
  });

  it("sperrt Teilrechnungen und Fremdwährung wie das Festschreiben und nennt denselben Satz als Fehler", () => {
    for (const rechnung of [{ variant: "abschlag" }, { currency: "USD" }]) {
      const { gesperrt, fehler } = wahl(oss(), rechnung);
      expect(gesperrt).toBe(ossBelegProbleme({ ...RECHNUNG, ...rechnung })[0]);
      expect(fehler).toBe(gesperrt);
    }
  });

  // „vertrieb“ bekommt keinen Stand (#607): Der Satz darf nichts über die Umsätze sagen, auch nicht indirekt über den Betrag
  it("behauptet ohne Stand nichts über die Schwelle und hält eine gewählte Behandlung nicht für falsch", () => {
    const klein = wahl(oss({ stand: [] }), { netto: 1 });
    expect(klein.gesperrt).toMatch(/ist hier nicht bekannt/);
    expect(klein.fehler).toBeNull();
    expect(wahl(oss({ stand: [] }), { netto: 9_000_000 })).toEqual(klein);
    expect(wahl(oss({ stand: [], ossOhneSchwelle: true })).gesperrt).toBeNull();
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
