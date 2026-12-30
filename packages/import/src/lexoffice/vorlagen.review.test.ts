import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lexRecurringTemplateSchema } from "./types.ts";
import { mapLexRecurring } from "./vorlagen.ts";

// Aus der unabhängigen Prüfung zu #4518; Quellen: developers.lexware.io (Recurring Templates Endpoint), help.lexware.de 548128 und 548835
const RAW = JSON.parse(readFileSync(new URL("../../test-fixtures/lexoffice/recurring-template.json", import.meta.url), "utf8"));
const ok = (over: Record<string, unknown>, settings: Record<string, unknown>, today = "2030-03-01") => {
  const mapped = mapLexRecurring(
    lexRecurringTemplateSchema.parse({ ...RAW, ...over, recurringTemplateSettings: { ...RAW.recurringTemplateSettings, ...settings } }),
    { units: [], smallBusiness: false, today },
  );
  if (!mapped.ok) throw new Error(mapped.reason);
  return mapped;
};

describe("mapLexRecurring: Termine und Hinweise (#4518)", () => {
  it("pausiert mit Startdatum (Listenbeispiel der Doku): der Rhythmus folgt dem Startdatum, nicht dem Tag des Abrufs", () => {
    const s = { executionInterval: "QUARTERLY", startDate: "2030-04-01", nextExecutionDate: null, lastExecutionDate: null, executionStatus: "PAUSED" };
    expect(ok({}, s, "2030-03-11").template).toMatchObject({ nextDate: "2030-04-01", anchorDay: 1 });
  });
  it("pausiert, heute schon ausgeführt: der nächste Termin liegt nach der letzten Ausführung", () => {
    const s = { startDate: null, nextExecutionDate: null, lastExecutionDate: "2030-03-10", executionStatus: "PAUSED" };
    expect(ok({}, s, "2030-03-10").template.nextDate).toBe("2030-04-10");
  });
  it("Lieferzeitraum rückwirkend wird genannt", () => {
    expect(ok({}, { shippingType: "serviceperiod", retroactiveInvoice: true }).hints.join(" ")).toMatch(/rückwirkend|vergangen/i);
  });
  it("0 % bei net ist zu prüfen (in Haben Nullsteuersatz, Kz 87)", () => {
    const line = { ...RAW.lineItems[0], unitPrice: { currency: "EUR", netAmount: 5, grossAmount: 5, taxRatePercentage: 0 } };
    expect(ok({ lineItems: [line] }, {}).hints.join(" ")).toMatch(/0 %/);
  });
  it("Enddatum vor dem nächsten Termin: Hinweis, dass die Serie abgelaufen ist", () => {
    const s = { endDate: "2029-12-31", nextExecutionDate: null, lastExecutionDate: "2029-12-10", executionStatus: "PAUSED" };
    expect(ok({}, s).hints.join(" ")).toMatch(/abgelaufen|vor dem nächsten Termin|vorbei/);
  });
  it("Monatsletzter vor dem 31.: Haben zählt am Kalendertag weiter und sagt es", () => {
    expect(ok({}, { nextExecutionDate: "2030-04-30", startDate: "2029-04-30" }).hints).toEqual([expect.stringContaining("am 30. weiter")]);
    expect(ok({}, { nextExecutionDate: "2030-04-30", startDate: "2029-04-30", executionInterval: "WEEKLY" }).hints).toEqual([]);
  });
  it("kursiv aus Lexware Office bleibt kursiv, eine Linie bleibt eine Linie", () => {
    expect(ok({ introduction: "__Danke__ für **alles**\n______" }, {}).template.intro).toBe("_Danke_ für **alles**\n______");
  });
});
