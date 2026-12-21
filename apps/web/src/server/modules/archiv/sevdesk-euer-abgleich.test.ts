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

const beleg = (date: string, net: number, tax: number, payments: [string, number][]) => ({
  source: "sevdesk" as const,
  direction: "einnahme" as const,
  date,
  status: payments.length > 0 ? "paid" : "open",
  net,
  tax,
  gross: net + tax,
  payment: {
    status: "balanced",
    openAmount: 0,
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
