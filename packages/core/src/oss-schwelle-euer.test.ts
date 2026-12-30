import { expect, it } from "vitest";
import { computeEuer } from "./euer.ts";
import { type EuRechnung, euSchwelle } from "./eu-schwelle.ts";

const rechnung = (nummer: string, leistungstag: string, netto: number): EuRechnung => ({
  id: nummer,
  nummer,
  kunde: "Testkunde",
  land: "AT",
  leistungstag,
  netto,
  einordnung: "schwelle",
  ohneErsatz: null,
});

it("zählt für das Überschreiten nur Rechnungen vor dem Verzicht", () => {
  // 6.000 € im Mai, Verzicht ab 01.10., danach 5.000 €: Die Schwelle galt nur für die erste Rechnung
  const stand = euSchwelle([rechnung("1", "2026-05-10", 600_000), rechnung("2", "2026-10-01", 500_000)], 2026, "2026-10-01");
  expect(stand).toMatchObject({ stufe: "verzicht", verzichtAb: "2026-10-01", ueberschreitend: null, nahe: false });
  expect(stand.laufend.schwelle).toBe(1_100_000);
});

it("bleibt nach einem Verzicht aus einem früheren Jahr auch bei hohen Umsätzen im Vorjahr beim Verzicht", () => {
  const stand = euSchwelle([rechnung("1", "2026-11-10", 2_000_000), rechnung("2", "2027-02-01", 1_500_000)], 2027, "2026-10-01");
  expect(stand.stufe).toBe("verzicht");
});

it("nennt im Nebenbuch je Monat nur das Entgelt, auch bei Teilzahlungen", () => {
  const totals = { net: 10_000, tax: 2_000, gross: 12_000, taxes: [{ rate: 2000, base: 10_000, tax: 2_000 }] };
  const zahlung = (date: string, paid: number) => ({ kind: "invoice" as const, date, paid, totals, treatment: "oss_lieferung" as const });
  const euer = computeEuer(2026, [zahlung("2026-07-15", 6_000), zahlung("2026-08-15", 6_000)]);
  expect(euer.monthly.einnahmen.slice(6, 8)).toEqual([5_000, 5_000]);
  expect(euer.einnahmen.filter((z) => z.amount !== 0)).toEqual([expect.objectContaining({ key: "einnahmenSteuerfrei", amount: 12_000 })]);
});
