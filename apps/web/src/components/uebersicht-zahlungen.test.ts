import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zahlungsAufgaben } from "./uebersicht-zahlungen.ts";

const zahlung = (documentId: string, supplierName: string, datum: string, skonto: { amount: number; percent: number } | null = null) => ({
  documentId,
  supplierName,
  open: 119_000,
  datum,
  skonto,
});

describe("Aufgaben zu Zahlungen (#4377)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-09-20T10:00:00Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("zeigt ohne offene Punkte nichts", () => {
    expect(zahlungsAufgaben([])).toEqual([]);
  });

  it("führt bei einem Beleg direkt dorthin", () => {
    const [skonto, faellig] = zahlungsAufgaben([zahlung("a", "Hosting", "2026-09-22", { amount: 2_380, percent: 200 }), zahlung("b", "Büro", "2026-09-19")]);
    expect(skonto).toMatchObject({ title: "Skonto läuft in 2 Tagen ab: Hosting", href: "/belege/a", frist: "2026-09-22" });
    expect(skonto!.detail).toBe("1.190,00\u00a0€ · 2\u00a0% Skonto (23,80\u00a0€) bis 22.09.2026");
    expect(faellig).toMatchObject({ title: "Beleg von Büro überfällig", href: "/belege/b", detail: "1.190,00\u00a0€ · fällig seit 19.09.2026" });
  });

  it("nennt vor der Fälligkeit und am Tag selbst, wann der Beleg fällig ist", () => {
    const [bald] = zahlungsAufgaben([zahlung("a", "Büro", "2026-09-23")]);
    expect(bald).toMatchObject({ title: "Beleg von Büro in 3 Tagen fällig", detail: "1.190,00\u00a0€ · fällig am 23.09.2026", frist: "2026-09-23" });
    const [heute] = zahlungsAufgaben([zahlung("a", "Büro", "2026-09-20")]);
    expect(heute).toMatchObject({ title: "Beleg von Büro heute fällig", detail: "1.190,00\u00a0€ · fällig am 20.09.2026" });
  });

  it("fasst mehrere zu je einem Eintrag zusammen, der zu den Überweisungen führt", () => {
    const [eintrag] = zahlungsAufgaben([zahlung("a", "Alt", "2026-09-01"), zahlung("b", "Heute", "2026-09-20")]);
    expect(eintrag).toMatchObject({ title: "2 Belege zu überweisen", to: "/ueberweisungen", action: "Überweisen" });
    expect(eintrag!.detail).toBe("Zuerst: Alt, fällig seit 01.09.2026");
    expect(eintrag!.href).toBeUndefined();
    const [ohneBereich] = zahlungsAufgaben([zahlung("a", "Alt", "2026-09-01"), zahlung("b", "Heute", "2026-09-20")], false);
    expect(ohneBereich).toMatchObject({ to: "/belege", action: "Ansehen" });
  });
});
