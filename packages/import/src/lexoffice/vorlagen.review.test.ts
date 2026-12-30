import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lexRecurringTemplateSchema } from "./types.ts";
import { mapLexRecurring } from "./vorlagen.ts";

// Aus der unabhängigen Prüfung zu #4518; Quellen: developers.lexware.io (Recurring Templates Endpoint), help.lexware.de 548128 und 548835
const RAW = JSON.parse(readFileSync(new URL("../../test-fixtures/lexoffice/recurring-template.json", import.meta.url), "utf8"));
const ok = (over: Record<string, unknown>, settings: Record<string, unknown> = {}, today = "2030-03-01") => {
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

describe("mapLexRecurring: Rundung, Texte und Grenzfälle (#4518)", () => {
  it("rundet eine Menge mit vier Nachkommastellen kaufmännisch: 4,0005 wird 4,001", () => {
    expect(ok({ lineItems: [{ ...RAW.lineItems[0], quantity: 4.0005 }] }, {}).template.lines[0]!.quantity).toBe(4001);
  });

  it("lässt zwei Unterstriche ohne Gegenstück stehen, etwa in einer Adresse", () => {
    expect(ok({ introduction: "Siehe https://example.com/a__b" }).template.intro).toBe("Siehe https://example.com/a__b");
    expect(ok({ introduction: "__Größe__, __ offen" }).template.intro).toBe("_Größe_, __ offen");
  });

  it("trennt beim Kürzen kein Emoji: kein halbes Zeichen im Text nach der Position", () => {
    const { template } = ok({ lineItems: [RAW.lineItems[0], { type: "text", name: "", description: `${"x".repeat(1999)}😀 Ende` }] });
    expect(template.lines[0]!.textAfter).not.toMatch(/\p{Surrogate}/u);
  });

  it("wöchentlich mit weit zurückliegendem Termin: nicht übernommen statt ein Termin in der Vergangenheit", () => {
    expect(() => ok({}, { executionInterval: "WEEKLY", startDate: "2000-01-03", nextExecutionDate: "2000-01-03" })).toThrow("liegt zu weit zurück");
  });

  it("pausiert mit späterem Startdatum: kein Termin vor dem Start", () => {
    const s = { startDate: "2030-06-15", nextExecutionDate: null, lastExecutionDate: "2030-02-15", executionStatus: "PAUSED" };
    expect(ok({}, s).template.nextDate).toBe("2030-06-15");
  });

  it("Schaltjahr und Monatsende bleiben am 31.", () => {
    expect(
      ok({}, { startDate: "2027-08-31", nextExecutionDate: null, lastExecutionDate: "2028-01-31", executionStatus: "PAUSED" }, "2028-02-10").template,
    ).toMatchObject({
      nextDate: "2028-02-29",
      anchorDay: 31,
    });
  });

  // Doku, Tax Conditions Details: taxTypeNote ist der Hinweis zur steuerfreien Steuerart, der auf der Rechnung steht
  it("steuerfrei mit Grund in taxTypeNote: der Hinweis nennt ihn, statt zu behaupten, er fehle", () => {
    const line = { ...RAW.lineItems[0], unitPrice: { currency: "EUR", netAmount: 100, grossAmount: 100, taxRatePercentage: 0 } };
    const hints = ok({ taxConditions: { taxType: "vatfree", taxTypeNote: "Steuerfrei nach § 4 Nr. 21 UStG" }, lineItems: [line] }).hints.join(" ");
    expect(hints).toContain("§ 4 Nr. 21 UStG");
    expect(hints).not.toContain("ohne Grund in den Daten");
  });
});
