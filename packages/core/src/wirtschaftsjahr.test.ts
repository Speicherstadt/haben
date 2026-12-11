import { describe, expect, it } from "vitest";
import { monthIndex } from "./afa-stufenplan.ts";
import { bwaZeitraum } from "./bwa-zeitraum.ts";
import {
  WIRTSCHAFTSJAHR_KALENDERJAHR,
  kalenderjahr,
  pruefeWirtschaftsjahrEinstellung,
  wirtschaftsjahr,
  wirtschaftsjahrBis,
  wirtschaftsjahreIm,
  wirtschaftsjahrZu,
  type WirtschaftsjahrEinstellung,
} from "./wirtschaftsjahr.ts";

// Wie die Firmendaten: Beginnmonat (company.wirtschaftsjahr_beginn), Gründungstag (company.founded_on), Umstellungen erst ab Teil 3
const OKTOBER: WirtschaftsjahrEinstellung = { beginnMonat: 10 };
const ab = (gruendung: string, e = OKTOBER): WirtschaftsjahrEinstellung => ({ ...e, gruendung });

describe("Kalenderjahr als Wirtschaftsjahr: wie bisher in Haben", () => {
  it.each(["2024-01-01", "2024-02-29", "2026-06-15", "2026-12-31", "2027-01-01"])("%s gehört zum Kalenderjahr", (datum) => {
    const jahr = kalenderjahr(datum);
    expect(wirtschaftsjahrZu(datum, WIRTSCHAFTSJAHR_KALENDERJAHR)).toEqual({ ...bwaZeitraum("jahr", jahr), jahr, bezeichnung: String(jahr), rumpf: false });
    expect(wirtschaftsjahr(jahr, WIRTSCHAFTSJAHR_KALENDERJAHR)).toEqual(wirtschaftsjahrZu(datum, WIRTSCHAFTSJAHR_KALENDERJAHR));
    expect(wirtschaftsjahreIm(jahr, WIRTSCHAFTSJAHR_KALENDERJAHR)).toHaveLength(1);
  });

  it("Monatsindex wie die AfA: Ende des Wirtschaftsjahres ist year * 12 + 11", () => {
    expect(monthIndex(wirtschaftsjahr(2026, WIRTSCHAFTSJAHR_KALENDERJAHR)!.bis)).toBe(2026 * 12 + 11);
  });
});

describe("Beginn Oktober", () => {
  it("01.10.2026 bis 30.09.2027 ist „2027“, gezeigt als 2026/27", () => {
    const wj = { von: "2026-10-01", bis: "2027-09-30", jahr: 2027, bezeichnung: "2026/27", rumpf: false };
    expect(wirtschaftsjahrZu("2026-10-01", OKTOBER)).toEqual(wj);
    expect(wirtschaftsjahrZu("2027-09-30", OKTOBER)).toEqual(wj);
    expect(wirtschaftsjahr(2027, OKTOBER)).toEqual(wj);
    expect(wirtschaftsjahrBis("2027-09-30", OKTOBER)).toEqual(wj);
    expect(wirtschaftsjahrBis("2027-12-31", OKTOBER)).toBeNull();
  });

  it("30.09.2026 gehört zum Wirtschaftsjahr davor", () => {
    expect(wirtschaftsjahrZu("2026-09-30", OKTOBER)).toMatchObject({ von: "2025-10-01", bis: "2026-09-30", jahr: 2026 });
  });

  it("ohne Gründungstag gilt der Beginnmonat auch für alle Daten vor der ersten Umstellung", () => {
    const spaeter = { beginnMonat: 10, umstellungen: [{ ab: "2027-10-01", beginnMonat: 1 }] };
    expect(wirtschaftsjahrZu("2025-05-01", spaeter)).toEqual({ von: "2024-10-01", bis: "2025-09-30", jahr: 2025, bezeichnung: "2024/25", rumpf: false });
  });

  it("Beginn Dezember: 01.12.2026 bis 30.11.2027", () => {
    const dezember = { beginnMonat: 12 };
    expect(wirtschaftsjahrZu("2026-12-01", dezember)).toMatchObject({ von: "2026-12-01", bis: "2027-11-30", jahr: 2027 });
    expect(wirtschaftsjahrZu("2026-11-30", dezember)).toMatchObject({ von: "2025-12-01", bis: "2026-11-30", jahr: 2026 });
  });

  it("Beginn März endet im Schaltjahr am 29.02.", () => {
    const maerz = { beginnMonat: 3 };
    expect(wirtschaftsjahrZu("2027-03-01", maerz)).toMatchObject({ von: "2027-03-01", bis: "2028-02-29", jahr: 2028 });
    expect(wirtschaftsjahrZu("2028-03-01", maerz)).toMatchObject({ bis: "2029-02-28" });
  });
});

describe("Rumpfwirtschaftsjahr bei Gründung (§ 8b Satz 2 Nr. 1 EStDV)", () => {
  it("Gründung 15.03.2026: 15.03.2026 bis 30.09.2026 ist „2026“", () => {
    const e = ab("2026-03-15");
    const erstes = { von: "2026-03-15", bis: "2026-09-30", jahr: 2026, bezeichnung: "2026", rumpf: true };
    expect(wirtschaftsjahrZu("2026-04-20", e)).toEqual(erstes);
    expect(wirtschaftsjahr(2026, e)).toEqual(erstes);
    expect(wirtschaftsjahr(2027, e)).toEqual({ von: "2026-10-01", bis: "2027-09-30", jahr: 2027, bezeichnung: "2026/27", rumpf: false });
  });

  it("Gründung 15.11.2026: 2026 endet keines, das erste ist 15.11.2026 bis 30.09.2027 („2027“)", () => {
    const e = ab("2026-11-15");
    expect(wirtschaftsjahreIm(2026, e)).toEqual([]);
    expect(wirtschaftsjahr(2026, e)).toBeNull();
    expect(wirtschaftsjahr(2027, e)).toEqual({ von: "2026-11-15", bis: "2027-09-30", jahr: 2027, bezeichnung: "2026/27", rumpf: true });
  });

  it("ohne Gründungstag (founded_on leer) wie ohne Angabe", () => {
    expect(wirtschaftsjahrZu("2026-04-20", { beginnMonat: 10, gruendung: null })).toEqual(wirtschaftsjahrZu("2026-04-20", OKTOBER));
  });

  it("Gründung am regulären Beginn ist kein Rumpfwirtschaftsjahr", () => {
    expect(wirtschaftsjahrZu("2026-12-01", ab("2026-10-01"))).toMatchObject({ von: "2026-10-01", rumpf: false });
  });

  it("lehnt ein Datum ab, das keines ist", () => {
    for (const datum of ["2026-02-30", "2026-13-01", "20260401", ""]) {
      expect(() => wirtschaftsjahrZu(datum, OKTOBER)).toThrow("ist kein Datum");
    }
  });

  it("wirtschaftsjahrBis lehnt auch mit Gründungstag ein Datum ab, das keines ist", () => {
    for (const datum of ["2026-02-30", "2026-13-01", ""]) {
      expect(() => wirtschaftsjahrBis(datum, ab("2026-03-15"))).toThrow("ist kein Datum");
    }
    expect(() => wirtschaftsjahrBis("2026-01-31", ab("2026-03-15", { beginnMonat: 13 }))).toThrow("Beginnmonat 13");
  });

  it("ein Datum vor der Gründung gehört zu keinem Wirtschaftsjahr", () => {
    expect(() => wirtschaftsjahrZu("2026-03-14", ab("2026-03-15"))).toThrow("vor der Gründung");
    expect(wirtschaftsjahrBis("2025-09-30", ab("2026-03-15"))).toBeNull();
  });

  it("AfA im Rumpfwirtschaftsjahr wie in einem vollen Jahr mit leerem Anfang: Anschaffung im April, 6 Monate bis 30.09.", () => {
    const wj = wirtschaftsjahr(2026, ab("2026-03-15"))!;
    expect(monthIndex(wj.bis) - monthIndex("2026-04-20") + 1).toBe(6);
  });
});

describe("Umstellung (§ 8b Satz 2 Nr. 2 EStDV)", () => {
  const umstellung = (datum: string, beginnMonat: number): WirtschaftsjahrEinstellung => ({
    ...OKTOBER,
    umstellungen: [{ ab: datum, beginnMonat }],
  });

  it("zurück zum Kalenderjahr: 2027 enden zwei Wirtschaftsjahre, das zweite ein Rumpfwirtschaftsjahr", () => {
    const e = umstellung("2027-10-01", 1);
    const regulaer = { von: "2026-10-01", bis: "2027-09-30", jahr: 2027, bezeichnung: "2026/27", rumpf: false };
    const rumpf = { von: "2027-10-01", bis: "2027-12-31", jahr: 2027, bezeichnung: "2027", rumpf: true };
    expect(wirtschaftsjahreIm(2027, e)).toEqual([regulaer, rumpf]);
    expect(() => wirtschaftsjahr(2027, e)).toThrow("Stichtag");
    expect(wirtschaftsjahrBis("2027-09-30", e)).toEqual(regulaer);
    expect(wirtschaftsjahrBis("2027-12-31", e)).toEqual(rumpf);
    expect(wirtschaftsjahr(2028, e)).toEqual({ von: "2028-01-01", bis: "2028-12-31", jahr: 2028, bezeichnung: "2028", rumpf: false });
  });

  it("von Oktober auf Juli: Rumpfwirtschaftsjahr 01.10.2027 bis 30.06.2028, je Kalenderjahr eines", () => {
    const e = umstellung("2027-10-01", 7);
    expect(wirtschaftsjahreIm(2027, e).map((w) => w.bis)).toEqual(["2027-09-30"]);
    expect(wirtschaftsjahr(2028, e)).toEqual({ von: "2027-10-01", bis: "2028-06-30", jahr: 2028, bezeichnung: "2027/28", rumpf: true });
    expect(wirtschaftsjahr(2029, e)).toMatchObject({ von: "2028-07-01", bis: "2029-06-30", rumpf: false });
  });

  it("Gründung 15.03.2027 und Umstellung zurück zum Kalenderjahr am 01.10.2027: zwei Rumpfwirtschaftsjahre enden 2027", () => {
    const e = { ...umstellung("2027-10-01", 1), gruendung: "2027-03-15" };
    expect(wirtschaftsjahreIm(2027, e)).toEqual([
      { von: "2027-03-15", bis: "2027-09-30", jahr: 2027, bezeichnung: "2027", rumpf: true },
      { von: "2027-10-01", bis: "2027-12-31", jahr: 2027, bezeichnung: "2027", rumpf: true },
    ]);
  });

  it("vom Kalenderjahr auf Oktober: Rumpfwirtschaftsjahr 01.01.2027 bis 30.09.2027", () => {
    const e = { ...WIRTSCHAFTSJAHR_KALENDERJAHR, umstellungen: [{ ab: "2027-01-01", beginnMonat: 10 }] };
    expect(wirtschaftsjahr(2026, e)).toMatchObject({ von: "2026-01-01", bis: "2026-12-31", rumpf: false });
    expect(wirtschaftsjahr(2027, e)).toEqual({ von: "2027-01-01", bis: "2027-09-30", jahr: 2027, bezeichnung: "2027", rumpf: true });
    expect(wirtschaftsjahr(2028, e)).toMatchObject({ von: "2027-10-01", bis: "2028-09-30", rumpf: false });
  });
});

describe("Prüfung der Einstellung", () => {
  const um = (...umstellungen: { ab: string; beginnMonat: number }[]): WirtschaftsjahrEinstellung => ({ ...OKTOBER, umstellungen });
  it.each([
    { was: "Beginnmonat 13", e: { beginnMonat: 13 }, meldung: "zwischen 1 und 12" },
    { was: "Beginnmonat 0", e: { beginnMonat: 0 }, meldung: "zwischen 1 und 12" },
    { was: "Beginnmonat 1,5", e: { beginnMonat: 1.5 }, meldung: "zwischen 1 und 12" },
    { was: "Umstellung auf Monat 13", e: um({ ab: "2027-10-01", beginnMonat: 13 }), meldung: "zwischen 1 und 12" },
    { was: "Umstellung im Monat 13", e: um({ ab: "2027-13-01", beginnMonat: 1 }), meldung: "Monatserster" },
    { was: "Umstellung nicht am Monatsersten", e: um({ ab: "2027-10-15", beginnMonat: 1 }), meldung: "Monatserster" },
    { was: "Umstellung auf denselben Beginnmonat", e: um({ ab: "2027-10-01", beginnMonat: 10 }), meldung: "keine Umstellung" },
    {
      was: "Umstellungen nicht aufsteigend",
      e: um({ ab: "2027-10-01", beginnMonat: 1 }, { ab: "2026-10-01", beginnMonat: 10 }),
      meldung: "nicht nach",
    },
    { was: "Umstellung mitten im Wirtschaftsjahr", e: um({ ab: "2027-07-01", beginnMonat: 1 }), meldung: "nicht am Beginn" },
    { was: "Gründungstag kein ISO-Datum", e: ab("2026-3-15"), meldung: "kein Datum" },
  ])("lehnt ab: $was", ({ e, meldung }) => {
    expect(() => pruefeWirtschaftsjahrEinstellung(e)).toThrow(meldung);
    expect(() => wirtschaftsjahrZu("2026-04-20", e)).toThrow(meldung);
  });
});
