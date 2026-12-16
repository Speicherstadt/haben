import { describe, expect, it } from "vitest";
import { imZeitraum, isoDatum, monatZeitraum, quartalZeitraum, zeitraumFelder, zeitraumText } from "./listen-zeitraum.ts";

describe("Zeitraum über Belegen und Umsätzen (#2330)", () => {
  it("lässt in der Adresse nur Tage durch, die es gibt, sonst bricht Postgres beim Vergleich ab", () => {
    expect(isoDatum.safeParse("2028-02-29").success).toBe(true);
    expect(isoDatum.safeParse("2026-02-30").success).toBe(false);
    expect(isoDatum.safeParse("2026-13-01").success).toBe(false);
    expect(zeitraumFelder.von.safeParse("2026-02-30").success).toBe(false);
    expect(zeitraumFelder.bis.safeParse("2026-04-31").success).toBe(false);
  });

  it("Quartal und Monat mit erstem und letztem Tag, auch im Schaltjahr", () => {
    expect(quartalZeitraum(2026, 4)).toEqual({ von: "2026-10-01", bis: "2026-12-31" });
    expect(monatZeitraum(2028, 2)).toEqual({ von: "2028-02-01", bis: "2028-02-29" });
  });

  it("nennt Jahr, Quartal und Monat beim Namen, sonst die Daten", () => {
    expect(zeitraumText({})).toBeNull();
    expect(zeitraumText({ von: "2026-01-01", bis: "2026-12-31" })).toBe("2026");
    expect(zeitraumText({ von: "2026-10-01", bis: "2026-12-31" })).toBe("4. Quartal 2026");
    expect(zeitraumText({ von: "2026-11-01", bis: "2026-11-30" })).toBe("November 2026");
    expect(zeitraumText({ von: "2026-11-01", bis: "2026-11-29" })).toBe("01.11.2026 bis 29.11.2026");
    expect(zeitraumText({ von: "2026-01-01", bis: "2027-12-31" })).toBe("01.01.2026 bis 31.12.2027");
    expect(zeitraumText({ von: "2026-03-01" })).toBe("ab 01.03.2026");
    expect(zeitraumText({ bis: "2026-03-31" })).toBe("bis 31.03.2026");
  });

  it("schließt beide Grenzen ein, eine fehlende Grenze begrenzt nicht", () => {
    const z = { von: "2026-04-01", bis: "2026-06-30" };
    expect(["2026-03-31", "2026-04-01", "2026-06-30", "2026-07-01"].map((t) => imZeitraum(t, z))).toEqual([false, true, true, false]);
    expect(imZeitraum("1999-01-01", { bis: "2026-01-01" })).toBe(true);
    expect(imZeitraum("2030-01-01", { von: "2026-01-01" })).toBe(true);
    expect(imZeitraum("2030-01-01", {})).toBe(true);
  });
});
