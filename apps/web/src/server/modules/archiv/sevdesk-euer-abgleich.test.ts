import { describe, expect, it, vi } from "vitest";

// Ohne Datenbank: Das Modul liest beim Laden nur die Tabellen, nie die Verbindung
vi.mock("../../db/index.ts", async () => ({ db: {}, schema: await import("../../db/schema.ts") }));

import { euerVergleich } from "./sevdesk-euer-abgleich.ts";

/* Vergleich der Gewinnermittlung von sevDesk mit den Belegen aus sevDesk (#3629), ohne Datenbank */

const summen = (euer: boolean) => ({
  euer,
  einnahmenNetto: 0,
  umsatzsteuer: euer ? 0 : null,
  ausgabenNetto: 0,
  vorsteuer: euer ? 0 : null,
  ustZahlungen: null,
  ustErstattungen: null,
  gewinn: 0,
});

const paidOf = (payments: [string, number][]) => Math.abs(payments.reduce((sum, [, amount]) => sum + amount, 0));

const beleg = (date: string, net: number, tax: number, payments: [string, number][]) => ({
  source: "sevdesk" as const,
  direction: "einnahme" as const,
  date,
  status: payments.length === 0 ? "open" : paidOf(payments) === Math.abs(net + tax) ? "paid" : "partlyPaid",
  net,
  tax,
  gross: net + tax,
  payment: {
    status: "balanced",
    openAmount: Math.abs(net + tax) - paidOf(payments),
    paidDate: payments.at(-1)?.[0] ?? null,
    items: payments.map(([date, amount]) => ({ type: "payment", date, amount })),
    history: "sevdesk" as const,
  },
});

const habenIn = (year: number, rows: ReturnType<typeof beleg>[], euer = true) =>
  Object.fromEntries(euerVergleich(year, rows, summen(euer))!.zeilen.map((z) => [z.label, z.haben]));

describe("euerVergleich", () => {
  it("teilt einen Beleg mit Teilzahlungen über Jahre ohne Centfehler auf", () => {
    // 1,00 € netto, 0,19 € Steuer, in drei Raten über drei Jahre: je Jahr gerundet ergäbe das 0,18 € Steuer
    const rows = [
      beleg("2023-12-01", 100, 19, [
        ["2023-12-10", 40],
        ["2024-02-01", 40],
        ["2025-01-05", 39],
      ]),
    ];
    const jahre = [2023, 2024, 2025].map((y) => habenIn(y, rows));
    expect(jahre.reduce((s, j) => s + j.Umsatzsteuer!, 0)).toBe(19);
    expect(jahre.reduce((s, j) => s + j["Einnahmen netto"]!, 0)).toBe(100);
    expect(jahre[0]).toMatchObject({ "Einnahmen netto": 34, Umsatzsteuer: 6 });
  });

  it("hebt Rechnung und Gutschrift auch bei halben Cent im Zahlungsjahr auf", () => {
    // 101,01 € netto, 19,19 € Steuer, zur Hälfte gezahlt: 959,5 ct Steuer, bei beiden Vorzeichen vom Nullpunkt weg gerundet
    const rechnung = beleg("2024-02-01", 10_101, 1_919, [["2024-02-10", 6_010]]);
    const gutschrift = beleg("2024-03-01", -10_101, -1_919, [["2024-03-10", -6_010]]);
    expect(habenIn(2024, [rechnung])).toMatchObject({ "Einnahmen netto": 5_050, Umsatzsteuer: 960 });
    expect(habenIn(2024, [gutschrift])).toMatchObject({ "Einnahmen netto": -5_050, Umsatzsteuer: -960 });
    expect(habenIn(2024, [rechnung, gutschrift])).toMatchObject({ "Einnahmen netto": 0, Umsatzsteuer: 0 });
  });

  it("rundet symmetrisch auch, wenn eine Mahngebühr die Zahlung berichtigt", () => {
    // Je 5,00 € Mahngebühr in der Zahlung: aufs Entgelt entfallen wieder 60,10 €
    const mitGebuehr = (vorzeichen: 1 | -1) => {
      const v = beleg("2024-02-01", vorzeichen * 10_101, vorzeichen * 1_919, [["2024-02-10", vorzeichen * 6_510]]);
      v.payment.items.push({ type: "dunningFee", date: "2024-02-10", amount: vorzeichen * -500 });
      v.payment.openAmount = 6_010;
      return v;
    };
    expect(habenIn(2024, [mitGebuehr(1)])).toMatchObject({ "Einnahmen netto": 5_050, Umsatzsteuer: 960 });
    expect(habenIn(2024, [mitGebuehr(-1)])).toMatchObject({ "Einnahmen netto": -5_050, Umsatzsteuer: -960 });
  });

  it("zählt bei GuV nach Belegdatum, unabhängig von der Zahlung", () => {
    const rows = [beleg("2023-12-20", 300_000, 57_000, [["2024-01-10", 357_000]]), beleg("2022-12-01", 1_000, 190, [["2023-01-02", 1_190]])];
    const v = euerVergleich(2023, rows, summen(false))!;
    expect(v.basis).toBe("belegdatum");
    expect(v.zeilen.map((z) => [z.label, z.haben])).toEqual([
      ["Einnahmen netto", 300_000],
      ["Ausgaben netto", 0],
      ["Gewinn", null],
    ]);
  });
});
