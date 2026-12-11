import { describe, expect, it } from "vitest";
import { addMonths, inputError, formatDateInput, boundsError, initialDay, keyStep, monthWeeks, monthJump, parseDateInput } from "./date-input.ts";

describe("parseDateInput", () => {
  it("liest deutsche Eingaben mit und ohne Nullen, Trenner der Zifferntastatur und ISO", () => {
    expect(parseDateInput("3.11.2026")).toBe("2026-11-03");
    expect(parseDateInput(" 03,11,2026 ")).toBe("2026-11-03");
    expect(parseDateInput("03112026")).toBe("2026-11-03");
    expect(parseDateInput("2026-11-03")).toBe("2026-11-03");
    expect(parseDateInput("")).toBe("");
  });

  it("nimmt keinen Tag, den es nicht gibt, und kein zweistelliges Jahr", () => {
    expect(parseDateInput("29.02.2026")).toBeNull();
    expect(parseDateInput("29.02.2028")).toBe("2028-02-29");
    expect(parseDateInput("31.04.2026")).toBeNull();
    expect(parseDateInput("3.11.26")).toBeNull();
    expect(parseDateInput("3.11.")).toBeNull();
  });

  it("zeigt das Datum deutsch, auch ein Jahr unter 1000 vierstellig", () => {
    expect(formatDateInput("2026-11-03")).toBe("03.11.2026");
    expect(formatDateInput("0002-01-02")).toBe("02.01.0002");
  });
});

describe("Kalender", () => {
  it("beginnt die Woche am Montag und lässt fremde Tage leer", () => {
    // 1. November 2026 ist ein Sonntag
    const weeks = monthWeeks(2026, 11);
    expect(weeks[0]).toEqual([null, null, null, null, null, null, "2026-11-01"]);
    expect(weeks.at(-1)?.[0]).toBe("2026-11-30");
    expect(weeks.at(-1)?.slice(1)).toEqual([null, null, null, null, null, null]);
  });

  it("bleibt beim Monatswechsel am Monatsende im Monat", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
  });

  it("führt Tasten nach APG und hält an den Grenzen", () => {
    expect(keyStep("2026-11-04", "Home", false)).toBe("2026-11-02");
    expect(keyStep("2026-11-04", "End", false)).toBe("2026-11-08");
    expect(keyStep("2026-11-30", "ArrowRight", false)).toBe("2026-12-01");
    expect(keyStep("2026-11-04", "PageDown", true)).toBe("2027-11-04");
    expect(keyStep("2026-11-04", "ArrowDown", false, undefined, "2026-11-08")).toBe("2026-11-08");
    expect(keyStep("2026-11-04", "Enter", false)).toBeNull();
  });

  it("öffnet auf dem gewählten Tag, sonst heute, in die Grenzen gerückt", () => {
    expect(initialDay("2026-03-01", "2026-12-09")).toBe("2026-03-01");
    expect(initialDay("", "2026-12-09", undefined, "2026-11-14")).toBe("2026-11-14");
  });
});

describe("Fehler am Feld", () => {
  it("nennt die Grenzen, die gesetzt sind", () => {
    expect(boundsError("2025-12-31", "2026-01-01", "2026-11-14")).toBe("Wähle einen Tag vom 01.01.2026 bis 14.11.2026.");
    expect(boundsError("2025-12-31", "2026-01-01")).toBe("Wähle einen Tag ab dem 01.01.2026.");
    expect(boundsError("2026-11-15", undefined, "2026-11-14")).toBe("Wähle einen Tag bis zum 14.11.2026.");
    expect(boundsError("2026-11-14", "2026-01-01", "2026-11-14")).toBeNull();
    expect(boundsError("", "2026-01-01", "2026-11-14")).toBeNull();
  });

  it("meldet getippten Text, der kein Tag ist, vor den Grenzen", () => {
    const kein = "Trag ein gültiges Datum als TT.MM.JJJJ ein, etwa 03.11.2026.";
    expect(inputError("31.04.2026", "2026-05-01", undefined, undefined, "2026-11-03")).toBe(kein);
    expect(inputError("abc", "", "2026-01-01", "2026-12-31", "2026-11-03")).toBe(kein);
    expect(inputError(null, "2027-01-01", "2026-01-01", "2026-12-31", "2026-11-03")).toBe("Wähle einen Tag vom 01.01.2026 bis 31.12.2026.");
    expect(inputError(null, "2026-05-01", "2026-01-01", "2026-12-31", "2026-11-03")).toBeNull();
    expect(inputError("", "", "2026-01-01", "2026-12-31", "2026-11-03")).toBeNull();
  });
});

describe("Sprung zu Monat und Jahr", () => {
  it("behält den Tag, höchstens den letzten des Monats", () => {
    expect(monthJump("2026-01-31", 2028, 2)).toBe("2028-02-29");
    expect(monthJump("2026-11-03", 2019, 4)).toBe("2019-04-03");
  });

  it("rückt in die Grenzen", () => {
    expect(monthJump("2026-11-20", 2026, 1, "2026-01-25")).toBe("2026-01-25");
    expect(monthJump("2026-11-03", 2026, 12, undefined, "2026-12-01")).toBe("2026-12-01");
  });
});
