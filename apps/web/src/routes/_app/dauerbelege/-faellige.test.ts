import { describe, expect, it } from "vitest";
import { faelligeBelege, knopfText, type FaelligeVorlage } from "./-faellige.ts";

const monatlich = (nextDate: string, status: FaelligeVorlage["status"] = "aktiv", endDate: string | null = null): FaelligeVorlage => ({
  nextDate,
  recurrence: "P1M",
  anchorDay: Number(nextDate.slice(8, 10)),
  endDate,
  status,
});

describe("Beschriftung „fällige jetzt anlegen“ nennt die Belege, nicht die Vorlagen (#3094)", () => {
  it("fünf fällige Termine: der Knopf nennt 5", () => {
    const anzahl = faelligeBelege([monatlich("2026-08-01")], "2026-12-13");
    expect(anzahl).toBe(5);
    expect(knopfText(anzahl)).toBe("5 fällige Belege jetzt anlegen");
  });

  it("ein Dauerbeleg seit dreizehn Monaten sind dreizehn Belege", () => {
    expect(knopfText(faelligeBelege([monatlich("2025-12-01")], "2026-12-13"))).toBe("13 fällige Belege jetzt anlegen");
  });

  it("ein einzelner fälliger Termin steht in der Einzahl", () => {
    expect(knopfText(faelligeBelege([monatlich("2026-12-01")], "2026-12-13"))).toBe("1 fälligen Beleg jetzt anlegen");
  });

  it("pausiert und beendet legen nichts an, auch wenn ihr Termin zurückliegt", () => {
    expect(faelligeBelege([monatlich("2025-12-01", "pausiert"), monatlich("2025-12-01", "beendet")], "2026-12-13")).toBe(0);
  });

  it("mehrere Vorlagen: summiert die Belege", () => {
    expect(faelligeBelege([monatlich("2026-12-01"), monatlich("2026-11-01")], "2026-12-13")).toBe(3);
  });

  it("das Enddatum begrenzt die Nachbuchung wie der Lauf", () => {
    expect(faelligeBelege([monatlich("2025-12-01", "aktiv", "2026-01-31")], "2026-12-13")).toBe(2);
  });
});
