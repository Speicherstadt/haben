import { describe, expect, it } from "vitest";
import {
  artZuCode,
  codeZuArt,
  ERSTES_JAHR,
  jahreAufzaehlung,
  jahrSchritt,
  KALENDERJAHR,
  LETZTES_JAHR,
  nachbarZeitraum,
  naheJahre,
  zeitraumSchritt,
} from "./jahre.ts";

describe("naheJahre", () => {
  it("nennt das laufende Jahr und die zwei davor, neuestes zuerst", () => {
    expect(naheJahre(2026, 2026)).toEqual([2026, 2025, 2024]);
  });

  it("nimmt ein gezeigtes Jahr außerhalb dazu, auch ein künftiges", () => {
    expect(naheJahre(2019, 2026)).toEqual([2026, 2025, 2024, 2019]);
    expect(naheJahre(2027, 2026)).toEqual([2027, 2026, 2025, 2024]);
  });
});

describe("nachbarZeitraum", () => {
  it("blättert Monate über den Jahreswechsel", () => {
    expect(nachbarZeitraum({ jahr: 2026, code: 1 }, -1)).toEqual({ jahr: 2025, code: 12 });
    expect(nachbarZeitraum({ jahr: 2025, code: 12 }, 1)).toEqual({ jahr: 2026, code: 1 });
    expect(nachbarZeitraum({ jahr: 2026, code: 6 }, 1)).toEqual({ jahr: 2026, code: 7 });
  });

  it("blättert Quartale über den Jahreswechsel und Kalenderjahre um ein Jahr", () => {
    expect(nachbarZeitraum({ jahr: 2026, code: 41 }, -1)).toEqual({ jahr: 2025, code: 44 });
    expect(nachbarZeitraum({ jahr: 2026, code: 44 }, 1)).toEqual({ jahr: 2027, code: 41 });
    expect(nachbarZeitraum({ jahr: 2026, code: 42 }, -1)).toEqual({ jahr: 2026, code: 41 });
    expect(nachbarZeitraum({ jahr: 2026, code: KALENDERJAHR }, -1)).toEqual({ jahr: 2025, code: KALENDERJAHR });
  });

  it("endet an den gültigen Jahren", () => {
    expect(nachbarZeitraum({ jahr: ERSTES_JAHR, code: 1 }, -1)).toBeNull();
    expect(nachbarZeitraum({ jahr: ERSTES_JAHR, code: 41 }, -1)).toBeNull();
    expect(nachbarZeitraum({ jahr: LETZTES_JAHR, code: KALENDERJAHR }, 1)).toBeNull();
    expect(nachbarZeitraum({ jahr: LETZTES_JAHR, code: 11 }, 1)).toEqual({ jahr: LETZTES_JAHR, code: 12 });
  });
});

describe("zeitraumSchritt", () => {
  it("nennt Art und Ziel des Pfeils", () => {
    expect(zeitraumSchritt({ jahr: 2026, code: 1 }, -1)?.label).toBe("Vormonat Dezember 2025");
    expect(zeitraumSchritt({ jahr: 2026, code: 44 }, 1)?.label).toBe("Folgequartal 1. Quartal 2027");
    expect(zeitraumSchritt({ jahr: 2026, code: KALENDERJAHR }, -1)?.label).toBe("Vorjahr 2025");
    expect(zeitraumSchritt({ jahr: LETZTES_JAHR, code: 12 }, 1)).toBeNull();
  });
});

describe("artZuCode und codeZuArt", () => {
  it("übersetzen den Zeitraum der Saldenliste hin und zurück", () => {
    for (const art of ["jahr", "q1", "q4", "m1", "m12"]) expect(codeZuArt(artZuCode(art))).toBe(art);
    expect(artZuCode("q3")).toBe(43);
    expect(artZuCode("m9")).toBe(9);
    expect(artZuCode("jahr")).toBe(KALENDERJAHR);
  });
});

describe("jahrSchritt", () => {
  it("nennt Vor- und Folgejahr, an den Grenzen nichts", () => {
    expect(jahrSchritt(2026, -1)).toEqual({ jahr: 2025, label: "Vorjahr 2025" });
    expect(jahrSchritt(2026, 1)).toEqual({ jahr: 2027, label: "Folgejahr 2027" });
    expect(jahrSchritt(ERSTES_JAHR, -1)).toBeNull();
    expect(jahrSchritt(LETZTES_JAHR, 1)).toBeNull();
  });
});

describe("jahreAufzaehlung", () => {
  it("fasst drei und mehr aufeinanderfolgende Jahre zu einem Bereich zusammen", () => {
    expect(jahreAufzaehlung([2015, 2012, 2013, 2014, 2018, 2020, 2021])).toBe("2012 bis 2015, 2018, 2020, 2021");
    expect(jahreAufzaehlung([2026])).toBe("2026");
  });
});
