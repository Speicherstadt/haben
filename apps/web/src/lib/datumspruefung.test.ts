import { describe, expect, it } from "vitest";
import { datumsfrage } from "./datumspruefung.ts";

describe("Datum vor dem Buchen prüfen (#4416)", () => {
  const stand = { heute: "2026-12-01", beginn: null };
  it("nennt den Tag ausgeschrieben und erklärt die Rückfrage", () => {
    expect(datumsfrage("2006-05-01", stand)).toContain("1. Mai 2006");
    expect(datumsfrage("2027-12-01", stand)).toContain("1. Dezember 2027");
  });
  it("fragt erst jenseits der beiden Grenzen nach", () => {
    for (const tag of ["2025-12-01", "2026-09-11", "2026-12-01", "2027-01-01"]) expect(datumsfrage(tag, stand)).toBeNull();
    expect(datumsfrage("2025-11-30", stand)).toMatch(/zwölf Monate/);
    expect(datumsfrage("2027-01-02", stand)).toMatch(/31 Tage/);
  });
  it("rechnet mit Kalendermonaten auch am Schalttag", () => {
    const schalttag = { heute: "2028-02-29", beginn: null };
    expect(datumsfrage("2027-02-28", schalttag)).toBeNull();
    expect(datumsfrage("2027-02-27", schalttag)).toMatch(/zwölf Monate/);
  });
  it("fragt vor dem ersten Tag der Bücher, aber nicht am Tag selbst", () => {
    const mitStart = { ...stand, beginn: "2026-10-01" };
    expect(datumsfrage("2026-09-30", mitStart)).toMatch(/vor dem Beginn der Bücher/);
    expect(datumsfrage("2026-10-01", mitStart)).toBeNull();
  });
  it("lässt leere und ungültige Tage der Eingabeprüfung", () => {
    for (const wert of [null, "", "2026-02-30", "2006-0", "1999-12-31", "2101-01-01", "20000-05-01"]) expect(datumsfrage(wert, stand)).toBeNull();
  });
});
