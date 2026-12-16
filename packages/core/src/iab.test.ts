import { describe, expect, it } from "vitest";
import { depreciationSchedule } from "./afa.ts";
import { specialDepreciationLimit } from "./afa-sonder.ts";
import { iabAbgangZuFrueh, iabAnlagenueberleitung, iabGewinnkorrektur, iabAbzug, iabHinzurechnung, iabRestkorrektur, iabAnlagenbasis } from "./iab.ts";

describe("Investitionsabzugsbetrag nach § 7g EStG", () => {
  it("berechnet Abzug, Hinzurechnung, AfA-Basis und Restkorrektur aus dem Abnahmefall", () => {
    expect(iabAbzug(20_000_000, 0, 4_000_000)).toBe(2_000_000);
    expect(iabHinzurechnung(2025, 2026, 2_000_000, 3_000_000, 1_500_000, 1_500_000)).toBe(1_500_000);
    expect(iabRestkorrektur(2025, 2027, 500_000)).toBeNull();
    expect(iabRestkorrektur(2025, 2028, 500_000)).toEqual({ jahr: 2025, betrag: 500_000 });
  });

  it("prüft Gewinn und offene Beträge getrennt und rundet die Obergrenze ab", () => {
    expect(iabAbzug(20_000_001, 0, 4_000_000)).toBe(0);
    expect(iabAbzug(20_000_000, 19_999_999, 4_000_000)).toBe(1);
    expect(iabAbzug(0, 0, 99)).toBe(49);
    expect(iabAbzug(null, 0, 4_000_000)).toBeNull();
    expect(iabAbzug(0, null, 4_000_000)).toBeNull();
  });

  it("lehnt Zuordnungen außerhalb der Frist oder über einer Betragsgrenze ab", () => {
    expect(iabHinzurechnung(2025, 2028, 500, 999, 499, 0)).toBe(999);
    expect(() => iabHinzurechnung(2025, 2029, 500, 1_000, 500, 0)).toThrow();
    expect(() => iabHinzurechnung(2025, 2028, 499, 1_000, 500, 0)).toThrow();
    expect(() => iabHinzurechnung(2025, 2028, 500, 999, 500, 0)).toThrow();
    expect(() => iabHinzurechnung(2025, 2028, 500, 1_000, 499, 500)).toThrow();
  });
});

describe("Teilzuordnungen eines Wirtschaftsguts", () => {
  const erste = { iabId: "2024-a", abzugsjahr: 2024, verfuegbar: 1_200_000, hinzurechnung: 800_000, herabsetzung: 600_000 };
  const zweite = { iabId: "2025-a", abzugsjahr: 2025, verfuegbar: 1_000_000, hinzurechnung: 700_000, herabsetzung: 400_000 };

  it("zieht nur die Herabsetzungen aus mehreren Abzugsjahren von den Kosten ab", () => {
    expect(iabAnlagenbasis(2026, 3_000_000, [erste, zweite])).toBe(2_000_000);
  });

  it("prüft die Kostengrenze über alle Teilzuordnungen und den offenen Betrag je IAB", () => {
    expect(() => iabAnlagenbasis(2026, 3_000_000, [erste, { ...zweite, hinzurechnung: 700_001 }])).toThrow(/50 %/);
    expect(() => iabAnlagenbasis(2026, 3_000_000, [erste, { ...zweite, verfuegbar: 699_999 }])).toThrow(/verfügbaren/);
  });

  it("lehnt doppelte Zuordnungen derselben IAB-Position ab", () => {
    expect(() => iabAnlagenbasis(2026, 4_000_000, [erste, erste])).toThrow(/einmal/);
  });
});

it("berechnet reguläre AfA und Sonder-AfA mit der geminderten Basis und stellt sie bei Rücknahme wieder her", () => {
  const anlage = { acquisitionDate: "2026-01-01", cost: 3_000_000, method: "linear" as const, usefulLifeMonths: 120 };
  const zuordnung = { iabId: "2025-a", abzugsjahr: 2025, verfuegbar: 2_000_000, hinzurechnung: 1_500_000, herabsetzung: 1_500_000 };
  const basis = iabAnlagenbasis(2026, anlage.cost, [zuordnung]);
  const sonderAfa = specialDepreciationLimit(anlage.acquisitionDate, basis);
  expect(sonderAfa).toBe(600_000);
  expect(depreciationSchedule({ ...anlage, cost: basis, specialDepreciation: [{ year: 2026, amount: sonderAfa }] })[0]).toMatchObject({
    depreciation: 150_000,
    specialDepreciation: 600_000,
  });
  const basisNachRuecknahme = iabAnlagenbasis(2026, anlage.cost, []);
  expect(depreciationSchedule({ ...anlage, cost: basisNachRuecknahme })[0]?.depreciation).toBe(300_000);
});

it("berechnet die ausserbilanzielle Gewinnkorrektur getrennt von der Herabsetzung", () => {
  expect(iabGewinnkorrektur({ iabAbzug: 2_000_000 })).toBe(-2_000_000);
  expect(iabGewinnkorrektur({ iabHinzurechnungVorjahr: 1_500_000, iabHinzurechnungVorZweiJahren: 50_000 })).toBe(1_550_000);
});

it("leitet die steuerliche Anlage über Anschaffung, Folgejahr und Abgang aus dem Handelsplan ab", () => {
  const anlage = { acquisitionDate: "2026-01-01", cost: 3_000_000, method: "linear" as const, usefulLifeMonths: 120, disposalDate: "2028-12-31" };
  const handelsplan = depreciationSchedule(anlage);
  const steuerplan = depreciationSchedule({ ...anlage, cost: 1_500_000 });
  const zeilen = handelsplan.map((handel, index) => iabAnlagenueberleitung(handel, steuerplan[index]!));
  expect(zeilen).toEqual([
    { anfang: 0, zugang: -1_500_000, afa: -150_000, abgang: 0, ende: -1_350_000, gewinn: -1_350_000 },
    { anfang: -1_350_000, zugang: 0, afa: -150_000, abgang: 0, ende: -1_200_000, gewinn: 150_000 },
    { anfang: -1_200_000, zugang: 0, afa: -150_000, abgang: -1_050_000, ende: 0, gewinn: 1_200_000 },
  ]);
});

it("wendet für das Kalenderjahr 2020 die reguläre Dreijahresfrist an", () => {
  expect(iabRestkorrektur(2020, 2022, 50_000)).toBeNull();
  expect(iabRestkorrektur(2020, 2023, 50_000)).toEqual({ jahr: 2020, betrag: 50_000 });
  expect(() => iabHinzurechnung(2020, 2024, 50_000, 100_000, 50_000, 0)).toThrow("Investitionsfrist");
});

it("erkennt den Abgang vor dem Ende des Folgejahres", () => {
  expect(iabAbgangZuFrueh("2026-01-01", "2027-12-30")).toBe(true);
  expect(iabAbgangZuFrueh("2026-01-01", "2027-12-31")).toBe(false);
  expect(iabAbgangZuFrueh("2026-01-01", null)).toBe(false);
});
