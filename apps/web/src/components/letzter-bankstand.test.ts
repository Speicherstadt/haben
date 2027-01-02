import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LetzterBankstand } from "../lib/letzter-bankstand.ts";
import { LiquiditaetHinweise } from "./LiquiditaetHinweise.tsx";
import { type UebersichtDaten, UebersichtKennzahlen } from "./UebersichtKennzahlen.tsx";
import { umsatzsteuerAufgaben, type VoranmeldungStand } from "./uebersicht-umsatzsteuer.ts";

vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: ReactNode }) => createElement("a", null, children) }));

/* Nennt der neueste Import keinen Kontostand, sagen Übersicht und Liquidität, von wann der Stand der Bank ist (#4343) */

const text = (html: string) => html.replace(/<[^>]+>/g, "|").replaceAll(/\|+/g, "|");
const bankstand = (danach: LetzterBankstand["danach"]): LetzterBankstand => ({ stand: 500_000, vom: "2026-11-14", danach });

describe("Aufgabe „Steuerkonto deckt die Zahllast nicht“", () => {
  const detail = (stand: LetzterBankstand | null) => {
    const steuer = { name: "Steuerkonto", bankstand: stand };
    const voranmeldung = { sent: true, vorStart: true, unbezahlt: [], ohneAbgabeOffen: [], steuerkontoNoetig: true, taxAccount: steuer, taxShortfall: 150_000 };
    return umsatzsteuerAufgaben({ monatswechsel: null } as unknown as UebersichtDaten, voranmeldung as unknown as VoranmeldungStand)[0]!.detail;
  };

  it("nennt den Stand der Bank, wenn danach ein Auszug fehlt, sonst nur den Fehlbetrag", () => {
    const fehlt = "Es fehlen 1.500,00\u00a0€ für offene Voranmeldungen";
    expect(detail(bankstand("luecke"))).toBe(`${fehlt}; Stand der Bank vom 14.11.2026, danach fehlt ein Auszug`);
    expect(detail(bankstand("eingerechnet"))).toBe(fehlt);
    expect(detail(null)).toBe(fehlt);
  });
});

describe("Hinweis der Liquiditätsvorschau", () => {
  const hinweis = (stand: LetzterBankstand | null, datum: string, zweck = "geschaeft") => {
    const konto = { name: "Girokonto", zweck, stand: 500_000, datum, alt: true, seit: null, offeneUmsaetze: 0, bankstand: stand };
    const konten = { konten: [konto] } as unknown as Parameters<typeof LiquiditaetHinweise>[0]["konten"];
    return text(renderToStaticMarkup(createElement(LiquiditaetHinweise, { konten, weitere: [], rolle: "steuerberater" })));
  };

  it("nennt den Tag des Stands und bis wann Haben weitergerechnet hat, ohne den Tag doppelt zu nennen", () => {
    expect(hinweis(bankstand("nichts"), "2026-11-20")).toContain("|Der Kontostand von Girokonto ist der Stand der Bank vom 14.11.2026.|");
    // `alt` ist im Test wahr: Der Satz zu einem alten Stand entfällt neben dem zum Stand der Bank
    expect(hinweis(bankstand("nichts"), "2026-11-20")).not.toContain("ist vom 20.11.2026");
    expect(hinweis(bankstand("eingerechnet"), "2026-11-20")).toContain(
      "|Der Kontostand von Girokonto ist der Stand der Bank vom 14.11.2026 plus die Umsätze bis 20.11.2026.|",
    );
    expect(hinweis(bankstand("luecke"), "2026-11-14")).toContain(
      "|Der Kontostand von Girokonto ist der Stand der Bank vom 14.11.2026. Weil danach ein Auszug fehlt, fehlen im Startwert alle Umsätze seitdem.|",
    );
    expect(hinweis(bankstand("luecke"), "2026-11-14", "ruecklage")).toContain("fehlen in der Rücklage alle Umsätze seitdem.|");
    expect(hinweis(null, "2026-11-20")).toContain("|Der Kontostand von Girokonto ist vom 20.11.2026.|");
  });
});

describe("Karte „Kontostand“ und Steuerkonto der Übersicht", () => {
  const karten = (stand: LetzterBankstand | null) => {
    const konto = (id: string, name: string, purpose: string) => ({
      ...{ id, name, purpose, openCount: 0, staleOpenCount: 0, balance: 500_000, balanceDate: "2026-11-20", balanceFromOpening: false },
      bankstand: stand,
    });
    const steuerkonto = konto("s", "Steuern", "steuer");
    const invoices = { openTotal: 0, overdueCount: 0, revenuePreviousMonth: 0, payables: { total: 0, count: 0, overdueCount: 0, nextDue: null } };
    const data = {
      kleinunternehmer: false,
      previousMonth: { year: 2026, month: 10 },
      invoices: { ...invoices, bank: [konto("g", "Girokonto", "geschaeft"), steuerkonto] },
    } as unknown as UebersichtDaten;
    const vat = { showVatPeriod: false, zahllast: 0, zahllastOffen: 0, taxShortfall: 0, taxAccount: steuerkonto } as unknown as VoranmeldungStand;
    return text(renderToStaticMarkup(createElement(UebersichtKennzahlen, { data, stand: vat })));
  };

  it("nennen bei einem Rückfall den Tag des Stands der Bank, sonst wie bisher den letzten Import", () => {
    const html = karten(bankstand("eingerechnet"));
    expect(html).toContain("|Kontostand Girokonto|5.000,00\u00a0€|Bankstand 14.11. + Umsätze|");
    expect(html).toContain("keine Zahllast offen|Bankstand 14.11. + Umsätze|");
    expect(karten(bankstand("luecke"))).toContain("|Stand 14.11. · Auszug fehlt|");
    expect(karten(null)).toContain("|Kontostand Girokonto|5.000,00\u00a0€|Stand letzter Import 20.11.2026|");
  });
});
