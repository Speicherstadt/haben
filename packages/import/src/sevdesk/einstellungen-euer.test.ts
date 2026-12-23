import { describe, expect, it } from "vitest";
import verlauf from "../../test-fixtures/sevdesk/buchhaltung-1.0/bookkeeping-settings-history.json" with { type: "json" };
import gewinn from "../../test-fixtures/sevdesk/buchhaltung-1.0/profit-and-loss.json" with { type: "json" };
import { SevdeskClient } from "./client.ts";
import { sevProfitAndLoss } from "./client-einstellungen.ts";
import { mapSevSettingsHistory, sevEuerAtYearEnd, sevSettingsHistorySchema } from "./einstellungen.ts";
import { sevEuerSummen, sevYearRange, stripSevProfitAndLoss } from "./euer.ts";

/* Verlauf der Buchhaltungseinstellungen und Gewinnermittlung von sevDesk (#3629), anonymisierte Antworten eines echten Kontos */

describe("Verlauf der Buchhaltungseinstellungen", () => {
  const changes = mapSevSettingsHistory(verlauf.objects.map((o) => sevSettingsHistorySchema.parse(o)));

  it("liest Versteuerung, Kleinunternehmer, und Gewinnermittlung je Änderung", () => {
    expect(changes.map((c) => [c.at.slice(0, 10), c.ist, c.kleinunternehmer, c.euer])).toEqual([
      ["2023-06-10", false, false, true],
      ["2023-11-26", true, false, true],
      ["2023-11-26", false, false, true],
      ["2023-12-29", true, false, true],
      ["2023-12-29", true, false, true],
    ]);
  });

  it("sortiert nach Zeitpunkt, unabhängig von der Reihenfolge der Antwort; ohne Zeitpunkt fällt ein Eintrag weg", () => {
    const raw = verlauf.objects.map((o) => sevSettingsHistorySchema.parse(o));
    const reversed = mapSevSettingsHistory([...raw].reverse());
    expect(reversed).toEqual(changes);
    expect(mapSevSettingsHistory([{ ...raw[0]!, create: null }])).toEqual([]);
  });

  it("kennt unbekannte Werte nicht", () => {
    const [c] = mapSevSettingsHistory([
      {
        id: "1",
        objectName: "x",
        create: "2024-01-01T00:00:00+01:00",
        taxationTarget: "2",
        smallSettlement: null,
        profitDeterminationMethod: "",
        accountingSystem: { id: "3" },
      },
    ]);
    expect(c).toEqual({ at: "2024-01-01T00:00:00+01:00", ist: null, kleinunternehmer: null, euer: null });
  });
});

describe("Gewinnermittlung zum Jahresende", () => {
  const change = (at: string, euer: boolean | null) => ({ at, ist: true, kleinunternehmer: false, euer });

  it("nimmt den letzten Stand vor Mitternacht deutscher Zeit, vor der ersten Änderung deren Stand", () => {
    const changes = [change("2023-06-10T14:13:04+02:00", false), change("2024-01-01T00:00:00+01:00", true)];
    expect([2022, 2023, 2024].map((year) => sevEuerAtYearEnd(changes, year))).toEqual([false, false, true]);
    expect(sevEuerAtYearEnd([], 2024)).toBe(true);
  });

  it("überspringt Einträge ohne Angabe zur Gewinnermittlung", () => {
    const danach = [change("2023-01-01T10:00:00+01:00", false), change("2023-06-01T10:00:00+02:00", null)];
    expect(sevEuerAtYearEnd(danach, 2023)).toBe(false);
    const davor = [change("2023-01-01T10:00:00+01:00", null), change("2024-06-01T10:00:00+02:00", false)];
    expect(sevEuerAtYearEnd(davor, 2023)).toBe(false);
    expect(sevEuerAtYearEnd([change("2023-01-01T10:00:00+01:00", null)], 2023)).toBe(true);
  });
});

describe("Gewinnermittlung von sevDesk je Jahr", () => {
  it("rechnet die EÜR in Cent: Ausgaben ohne Vorsteuer und Umsatzsteuer an das Finanzamt", () => {
    expect(sevEuerSummen(gewinn["2024-true"].objects, true)).toEqual({
      euer: true,
      einnahmenNetto: 1200000,
      umsatzsteuer: 228000,
      // totalcosts 6838.25 − vatout 600 − taxout 1500; ein Darlehen (eigenes Konto 900003) mindert in sevDesk die Kosten
      ausgabenNetto: 473825,
      vorsteuer: 60000,
      ustZahlungen: 150000,
      ustErstattungen: 15000,
      gewinn: 759175,
    });
  });

  it("zählt im Jahr mit Soll-Versteuerung nach Zufluss; nach Belegdatum (GuV) ohne Steuern", () => {
    const euer = sevEuerSummen(gewinn["2023-true"].objects, true);
    const guv = sevEuerSummen(gewinn["2023-false"].objects, false);
    expect(euer.einnahmenNetto).toBe(1000000);
    expect(guv).toEqual({
      euer: false,
      einnahmenNetto: 900000,
      umsatzsteuer: null,
      ausgabenNetto: 150000,
      vorsteuer: null,
      ustZahlungen: null,
      ustErstattungen: null,
      gewinn: 800000,
    });
  });

  it("nimmt die Einnahmen netto aus totalrevenue, der Summe von sevDesk", () => {
    const o = gewinn["2024-true"].objects;
    const mitSteuerfreien = { ...o, earnings: { ...o.earnings, revenue_without_tax: { value: 50 } }, totalrevenue: { value: 12050 } };
    expect(sevEuerSummen(mitSteuerfreien, true).einnahmenNetto).toBe(1205000);
  });

  it("nimmt fürs Archiv die gezählten Belege heraus, Werte und Namen der Konten bleiben", () => {
    const stripped = stripSevProfitAndLoss(gewinn["2024-true"].objects) as (typeof gewinn)["2024-true"]["objects"];
    expect(JSON.stringify(stripped)).not.toContain("VoucherPos");
    expect(stripped.costs.ic["900003"]).toEqual({ name: "<anon>", value: -1000 });
    expect(stripped.profit).toEqual({ value: 7591.75 });
    expect(sevEuerSummen(stripped, true)).toEqual(sevEuerSummen(gewinn["2024-true"].objects, true));
  });

  it("fragt das Kalenderjahr ab wie die Web-App: Mitternacht deutscher Zeit am 1.1. und am 31.12.", async () => {
    expect(sevYearRange(2024)).toEqual({ startDate: 1704063600, endDate: 1735599600 });
    const urls: URL[] = [];
    const client = new SevdeskClient({
      apiKey: "token",
      minIntervalMs: 0,
      fetch: (async (input: RequestInfo | URL) => {
        urls.push(new URL(String(input)));
        return new Response(JSON.stringify(gewinn["2024-true"]), { headers: { "content-type": "application/json" } });
      }) as typeof fetch,
    });
    const objects = await sevProfitAndLoss(client, 2024, true);
    expect(urls[0]!.pathname).toMatch(/\/Aggregator\/getProfitAndLossCalculation$/);
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({ startDate: "1704063600", endDate: "1735599600", actualTaxation: "true" });
    expect(objects).toEqual(gewinn["2024-true"].objects);
  });

  it("liefert null, wenn sevDesk statt der Gewinnermittlung eine leere Liste schickt", async () => {
    const client = new SevdeskClient({
      apiKey: "token",
      minIntervalMs: 0,
      fetch: (async () => new Response(JSON.stringify({ objects: [] }), { headers: { "content-type": "application/json" } })) as typeof fetch,
    });
    expect(await sevProfitAndLoss(client, 2024, true)).toBeNull();
  });
});
