import { describe, expect, it } from "vitest";
import { faelligeBelege, type FaelligeVorlage } from "./-faellige.ts";

const monatlich = (nextDate: string, status: FaelligeVorlage["status"] = "aktiv", endDate: string | null = null): FaelligeVorlage => ({
  nextDate,
  recurrence: "P1M",
  anchorDay: Number(nextDate.slice(8, 10)),
  endDate,
  status,
});

describe("fällige Belege einer Liste aus Dauerbelegen", () => {
  it("zählt je fälligem Termin einen Beleg, auch die verpassten: ein Dauerbeleg seit dem 01.12.2025 sind 13, nicht 1", () => {
    expect(faelligeBelege([monatlich("2025-12-01")], "2026-12-13")).toEqual({
      anzahl: 13,
      erster: "2025-12-01",
      letzter: "2026-12-01",
      vorlagen: 1,
    });
  });

  it("nichts fällig: keine Zahl und kein Datum", () => {
    expect(faelligeBelege([monatlich("2027-01-01")], "2026-12-13")).toEqual({ anzahl: 0, erster: null, letzter: null, vorlagen: 0 });
  });

  it("pausiert und beendet legen nichts an, auch wenn ihr Termin zurückliegt", () => {
    const faellig = faelligeBelege([monatlich("2025-12-01", "pausiert"), monatlich("2025-12-01", "beendet")], "2026-12-13");
    expect(faellig).toEqual({ anzahl: 0, erster: null, letzter: null, vorlagen: 0 });
  });

  it("mehrere Vorlagen: summiert die Belege und nennt den ältesten und den jüngsten Termin", () => {
    const faellig = faelligeBelege([monatlich("2026-12-01"), monatlich("2026-11-01", "aktiv", "2026-12-31")], "2026-12-13");
    expect(faellig).toEqual({ anzahl: 3, erster: "2026-11-01", letzter: "2026-12-01", vorlagen: 2 });
  });

  it("das Enddatum begrenzt die Nachbuchung wie der Lauf", () => {
    expect(faelligeBelege([monatlich("2025-12-01", "aktiv", "2026-01-31")], "2026-12-13").anzahl).toBe(2);
  });
});
