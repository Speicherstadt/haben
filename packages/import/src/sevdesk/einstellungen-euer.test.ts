import { describe, expect, it } from "vitest";
import verlauf from "../../test-fixtures/sevdesk/buchhaltung-1.0/bookkeeping-settings-history.json" with { type: "json" };
import gewinn from "../../test-fixtures/sevdesk/buchhaltung-1.0/profit-and-loss.json" with { type: "json" };
import { SevdeskClient } from "./client.ts";
import { sevProfitAndLoss } from "./client-einstellungen.ts";
import { mapSevSettingsHistory, sevSettingsHistorySchema } from "./einstellungen.ts";
import { sevEuerSummen, sevYearRange, stripSevProfitAndLoss } from "./euer.ts";

/* Verlauf der Buchhaltungseinstellungen und Gewinnermittlung von sevDesk (#3629), anonymisierte Antworten eines echten Kontos */

describe("Verlauf der Buchhaltungseinstellungen", () => {
  const changes = mapSevSettingsHistory(verlauf.objects.map((o) => sevSettingsHistorySchema.parse(o)));

  it("liest Versteuerung, Kleinunternehmer, Gewinnermittlung und Kontenrahmen je Änderung", () => {
    expect(changes.map((c) => [c.at.slice(0, 10), c.ist, c.kleinunternehmer, c.euer, c.kontenrahmen])).toEqual([
      ["2023-06-10", false, false, true, "SKR04"],
      ["2023-11-26", true, false, true, "SKR04"],
      ["2023-11-26", false, false, true, "SKR04"],
      ["2023-12-29", true, false, true, "SKR04"],
      ["2023-12-29", true, false, true, "SKR03"],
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
    expect(c).toEqual({ at: "2024-01-01T00:00:00+01:00", ist: null, kleinunternehmer: null, euer: null, kontenrahmen: null });
  });
});

describe("Gewinnermittlung von sevDesk je Jahr", () => {
  it("rechnet die EÜR in Cent: Ausgaben ohne Vorsteuer und Umsatzsteuer an das Finanzamt", () => {
    expect(sevEuerSummen(gewinn["2024-true"].objects, true)).toEqual({
      euer: true,
      einnahmenNetto: 2344536,
      umsatzsteuer: 445463,
      // totalcosts 5326.89 − vatout 3221.31 − taxout 1640.96; ein Darlehen (eigenes Konto 1128015) mindert in sevDesk die Kosten
      ausgabenNetto: 46462,
      vorsteuer: 322131,
      ustZahlungen: 164096,
      ustErstattungen: 81378,
      gewinn: 2338688,
    });
  });

  it("zählt im Jahr mit Soll-Versteuerung nach Zufluss; nach Belegdatum (GuV) ohne Steuern", () => {
    const euer = sevEuerSummen(gewinn["2023-true"].objects, true);
    const guv = sevEuerSummen(gewinn["2023-false"].objects, false);
    expect(euer.einnahmenNetto).toBe(2050818);
    expect(guv).toEqual({
      euer: false,
      einnahmenNetto: 1908645,
      umsatzsteuer: null,
      ausgabenNetto: 251072,
      vorsteuer: null,
      ustZahlungen: null,
      ustErstattungen: null,
      gewinn: 1657573,
    });
  });

  it("nimmt fürs Archiv die gezählten Belege heraus, Werte und Namen der Konten bleiben", () => {
    const stripped = stripSevProfitAndLoss(gewinn["2024-true"].objects) as (typeof gewinn)["2024-true"]["objects"];
    expect(JSON.stringify(stripped)).not.toContain("VoucherPos");
    expect(stripped.costs.ic["1128015"]).toEqual({ name: "<anon>", value: -4649.97 });
    expect(stripped.profit).toEqual({ value: 23386.88 });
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
