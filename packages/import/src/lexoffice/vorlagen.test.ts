import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lexRecurringTemplateSchema } from "./types.ts";
import { mapLexRecurring } from "./vorlagen.ts";

// Form nach developers.lexware.io (Recurring Templates Endpoint); Namen und Beträge erfunden
const RAW = JSON.parse(readFileSync(new URL("../../test-fixtures/lexoffice/recurring-template.json", import.meta.url), "utf8"));
const TODAY = "2030-03-01";
const LINE = RAW.lineItems[0];
const map = (over: Record<string, unknown> = {}, settings: Record<string, unknown> = {}, options: { smallBusiness?: boolean; units?: string[] } = {}) =>
  mapLexRecurring(lexRecurringTemplateSchema.parse({ ...RAW, ...over, recurringTemplateSettings: { ...RAW.recurringTemplateSettings, ...settings } }), {
    units: options.units ?? [],
    smallBusiness: options.smallBusiness ?? false,
    today: TODAY,
  });
const ok = (...args: Parameters<typeof map>) => {
  const mapped = map(...args);
  if (!mapped.ok) throw new Error(mapped.reason);
  return mapped;
};
const reason = (...args: Parameters<typeof map>) => {
  const mapped = map(...args);
  return mapped.ok ? null : mapped.reason;
};

describe("mapLexRecurring", () => {
  it("Kunde, Texte, Positionen in Cent und Tausendsteln, Intervall, Termin und Zahlungsziel", () => {
    expect(map()).toEqual({
      ok: true,
      contactLexofficeId: "97c5794f-8ab2-43ad-b459-c5980b055e4d",
      paymentTermDays: 10,
      hints: [],
      template: {
        name: "Wartungsvertrag",
        intro: "Wie vereinbart berechnen wir:",
        note: "Vielen Dank für die gute Zusammenarbeit.",
        taxTreatment: "regulaer",
        priceMode: "netto",
        lines: [
          {
            description: "Wartung",
            detail: "Updates und Backup",
            itemNumber: "",
            quantity: 1500,
            unit: "Std.",
            unitPrice: 10_000,
            taxRate: 1900,
            textAfter: "Hinweis\nAnfahrt inklusive.",
          },
        ],
        recurrence: "P1M",
        anchorDay: 15,
        nextDate: "2030-03-15",
        endDate: null,
        servicePeriod: "keiner",
      },
    });
  });

  it.each([
    ["WEEKLY", "P1W"],
    ["BIWEEKLY", "P2W"],
    ["MONTHLY", "P1M"],
    ["QUARTERLY", "P3M"],
    ["BIANNUALLY", "P6M"],
    ["ANNUALLY", "P1Y"],
  ])("Intervall %s wird %s", (executionInterval, recurrence) => {
    expect(ok({}, { executionInterval }).template.recurrence).toBe(recurrence);
  });

  it("nennt ein unbekanntes Intervall, statt zu raten", () => {
    expect(reason({}, { executionInterval: "DAILY" })).toContain("„DAILY“");
    expect(reason({}, { executionInterval: "constructor" })).toContain("„constructor“");
  });

  it("Bruttopreise bleiben brutto", () => {
    const { template } = ok({ taxConditions: { taxType: "gross" } });
    expect(template).toMatchObject({ priceMode: "brutto", taxTreatment: "regulaer", lines: [{ unitPrice: 11_900 }] });
  });

  const zero = [{ ...LINE, unitPrice: { currency: "EUR", netAmount: 100, grossAmount: 100, taxRatePercentage: 0 } }];
  it.each([
    ["intraCommunitySupply", "ig_lieferung"],
    ["constructionService13b", "bauleistung_13b"],
    ["externalService13b", "reverse_charge"],
    ["thirdPartyCountryService", "drittland"],
    ["thirdPartyCountryDelivery", "ausfuhr"],
    ["vatfree", "steuerfrei"],
  ])("Steuerart %s wird %s und ist zu prüfen", (taxType, treatment) => {
    const mapped = ok({ taxConditions: { taxType }, lineItems: zero });
    expect(mapped.template).toMatchObject({ taxTreatment: treatment, priceMode: "netto" });
    expect(mapped.hints).toEqual([expect.stringContaining("Umsatzsteuer")]);
  });

  it("steuerfrei ist beim Kleinunternehmer § 19 UStG", () => {
    expect(ok({ taxConditions: { taxType: "vatfree" }, lineItems: zero }, {}, { smallBusiness: true }).template.taxTreatment).toBe("kleinunternehmer");
  });

  it.each([
    ["Photovoltaik", { taxConditions: { taxType: "photovoltaicEquipment" }, lineItems: zero }, "photovoltaicEquipment"],
    ["OSS", { taxConditions: { taxType: "gross", taxSubType: "distanceSales" } }, "OSS"],
    ["Steuer trotz steuerfreier Steuerart", { taxConditions: { taxType: "externalService13b" } }, "widersprechen"],
    ["fremder Steuersatz", { lineItems: [{ ...LINE, unitPrice: { ...LINE.unitPrice, taxRatePercentage: 16 } }] }, "Steuersatz 16 %"],
    ["fehlender Steuersatz", { lineItems: [{ ...LINE, unitPrice: { currency: "EUR", netAmount: 100 } }] }, "Steuersatz"],
    ["fehlender Preis", { lineItems: [{ ...LINE, unitPrice: { currency: "EUR", taxRatePercentage: 19 } }] }, "Preis"],
    ["Positionsrabatt", { lineItems: [{ ...LINE, discountPercentage: 10 }] }, "Rabatt"],
    ["Gesamtrabatt", { totalPrice: { currency: "EUR", totalDiscountPercentage: 5 } }, "Rabatt"],
    ["Menge null", { lineItems: [{ ...LINE, quantity: 0 }] }, "Menge 0"],
    ["Fremdwährung", { totalPrice: { currency: "CHF" } }, "CHF"],
    ["ohne Positionen", { lineItems: [RAW.lineItems[1]] }, "keine Positionen"],
  ])("nicht übernehmbar: %s", (_fall, over, text) => {
    expect(reason(over)).toContain(text);
  });

  it("nennt Bruchteile von Cent, feinere Mengen und fremde Einheiten", () => {
    const mapped = ok({ lineItems: [{ ...LINE, quantity: 0.3333, unitName: "Kiste", unitPrice: { ...LINE.unitPrice, netAmount: 0.1234 } }] });
    expect(mapped.template.lines[0]).toMatchObject({ quantity: 333, unit: "Stk.", unitPrice: 12 });
    expect(mapped.hints).toEqual([expect.stringContaining("0,1234"), expect.stringContaining("0,3333"), expect.stringContaining("„Kiste“")]);
    expect(ok({ lineItems: [{ ...LINE, unitName: "Kiste" }] }, {}, { units: ["Kiste"] }).template.lines[0]!.unit).toBe("Kiste");
  });

  it("Text vor der ersten Position kommt in die Einleitung", () => {
    const { template } = ok({ lineItems: [{ type: "text", name: "Paket A" }, LINE] });
    expect(template.intro).toBe("Wie vereinbart berechnen wir:\n\nPaket A");
    expect(template.lines[0]!.textAfter).toBe("");
  });

  it("verpasste Termine legt Haben nicht nach: der erste ab heute, am Monatsletzten", () => {
    const mapped = ok({}, { startDate: "2029-10-31", nextExecutionDate: "2030-02-28" });
    expect(mapped.template).toMatchObject({ nextDate: "2030-03-31", anchorDay: 31 });
    expect(mapped.hints).toEqual([expect.stringContaining("28.02.2030")]);
  });

  it("pausiert ohne Termin: ab der letzten Ausführung weitergerechnet, sonst heute, beides zu prüfen", () => {
    const paused = { executionStatus: "PAUSED", startDate: null, nextExecutionDate: null };
    const weiter = ok({}, { ...paused, lastExecutionDate: "2029-12-10" });
    expect(weiter.template).toMatchObject({ nextDate: "2030-03-10", anchorDay: 10 });
    expect(weiter.hints).toEqual([expect.stringContaining("pausiert")]);
    const nie = ok({}, { ...paused, lastExecutionDate: null });
    expect(nie.template).toMatchObject({ nextDate: TODAY, anchorDay: 1 });
    expect(nie.hints).toEqual([expect.stringContaining("pausiert")]);
  });

  it("nennt, was Haben anders macht: Enddatum, Versand, Leistungszeitraum, Skonto, Sprache, Zahlungsziel", () => {
    const mapped = ok(
      { language: "en", paymentConditions: { paymentTermDuration: 200, paymentDiscountConditions: { discountPercentage: 2, discountRange: 7 } } },
      { endDate: "2031-12-31", finalize: true, shippingType: "serviceperiod", lastExecutionFailed: true },
    );
    expect(mapped.template.endDate).toBe("2031-12-31");
    expect(mapped.paymentTermDays).toBeNull();
    for (const text of ["Enddatum 31.12.2031", "E-Mail", "Leistungszeitraum", "Skonto 2 % in 7 Tagen", "Sprache", "Zahlungsziel", "fehlgeschlagen"])
      expect(
        mapped.hints.some((hint) => hint.includes(text)),
        text,
      ).toBe(true);
    expect(mapped.hints).toHaveLength(7);
  });

  it("kürzt zu lange Texte und sagt es", () => {
    const mapped = ok({ title: "T".repeat(201), introduction: "E".repeat(2001) });
    expect(mapped.template.name).toHaveLength(200);
    expect(mapped.template.intro).toHaveLength(2000);
    expect(mapped.hints).toHaveLength(2);
  });
});
