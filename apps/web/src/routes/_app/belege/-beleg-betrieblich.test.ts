import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BetrieblichZeilen } from "./-beleg-abrechnung.tsx";
import { BelegSummen } from "./-beleg-summen.tsx";
import type { Detail } from "./-beleg-vorschau.tsx";
import type { DocumentFormState } from "./-beleg-zustand.ts";

/*
 * Der betriebliche Gesamtanteil als Summe (#3005, Nebenbefund 3): Angezeigt wurde nur die Prozentzeile je Position; bei
 * vielen Positionen musste der Nutzer die Entnahme selbst zusammenzählen. Die Summenzeile nennt betrieblich und privat
 * über alle Positionen, die Entnahme in der Zahl, die gebucht wird. Alle Beträge sind erfunden.
 */

function zeilen(
  entnahmen: Map<number, { net: number; tax: number }> | null,
  gross: number | null,
  { foreign = false, currencyCode = "EUR", reverseCharge = null }: { foreign?: boolean; currencyCode?: string; reverseCharge?: string | null } = {},
) {
  const f = { gross, entnahmen, foreign, currencyCode, reverseCharge } as unknown as DocumentFormState;
  return renderToStaticMarkup(createElement(BetrieblichZeilen, { f }));
}

/** Ein gewöhnlicher Beleg mit Privatanteil, wie ihn die Summen unter den Positionen sehen */
function belegMitPrivatanteil() {
  const saetze = [{ taxRate: 1900, net: 10_000, tax: 1_900, berechnet: 1_900 }];
  const position = {
    key: 1,
    category: "buero",
    ownAccountId: "",
    kost1Id: "",
    kost2Id: "",
    description: "",
    taxRate: 1900,
    betrag: "119,00",
    net: 10_000,
    parentKey: null,
    tax: 1_900,
    prozent: "",
    fest: null,
    privatBetrag: null,
    flaeche: null,
    vorschlag: false,
  };
  const anteil = { ...position, key: 2, category: "privatentnahme", parentKey: 1, prozent: "40" };
  const f = {
    saetze,
    parsed: saetze,
    positionen: [position, anteil],
    steuerLautBeleg: {},
    steuerGehalten: { current: new Set<number>() },
    zusatzSaetze: [],
    verworfeneSaetze: [],
    vorsteuerAnteile: {},
    reverseCharge: null,
    readOnly: true,
    locked: false,
    foreign: false,
    currencyCode: "EUR",
    gross: 11_900,
    euroGross: 11_900,
    gesamt: "119,00",
    setGesamt: () => {},
    setSteuerLautBeleg: () => {},
    setZusatzSaetze: () => {},
    setVerworfeneSaetze: () => {},
    setDirty: () => {},
    error: () => undefined,
    rest: 0,
    abrechnung: null,
    entnahmen: new Map([[1900, { net: 4_000, tax: 760 }]]),
    documentDate: "2026-09-15",
    serviceFrom: "",
    serviceTo: "",
    confirmedRate: null,
    setConfirmedRate: () => {},
    touch: () => () => {},
    averageTaxRateApplies: false,
    basis: "brutto",
  } as unknown as DocumentFormState;
  const data = { lautBeleg: null, issues: [] } as unknown as Detail;
  return renderToStaticMarkup(createElement(BelegSummen, { f, data }));
}

describe("Summenzeile betrieblicher Gesamtanteil", () => {
  it("nennt betrieblich und privat als Summen über alle Positionen", () => {
    // Kostensumme 119,00 €, davon 40,00 € netto und 7,60 € Steuer privat: betrieblich bleiben 71,40 €
    const html = zeilen(new Map([[1900, { net: 4_000, tax: 760 }]]), 11_900);
    expect(html).toContain("davon betrieblich");
    expect(html).toMatch(/71,40\s€/);
    expect(html).toContain("davon privat (Entnahme)");
    expect(html).toMatch(/47,60\s€/);
  });

  it("zeigt ohne Privatanteil nichts", () => {
    expect(zeilen(new Map(), 11_900)).toBe("");
    expect(zeilen(null, 11_900)).toBe("");
  });

  it("nennt Beträge in Fremdwährung mit dem Währungscode statt Euro", () => {
    // 119,00 USD, davon 40,00 USD und 7,60 USD privat: betrieblich bleiben 71,40 USD
    const html = zeilen(new Map([[1900, { net: 4_000, tax: 760 }]]), 11_900, { foreign: true, currencyCode: "USD" });
    expect(html).toMatch(/71,40\sUSD/);
    expect(html).toMatch(/47,60\sUSD/);
    expect(html).not.toContain("€");
  });

  it.each(["eu", "ig_erwerb"])("§ 13b/Erwerb (%s): davon betrieblich ist der betriebliche Aufwand, die Entnahme brutto", (reverseCharge) => {
    // 100,00 € netto, davon 40 % privat (40,00 € netto und 7,60 € Steuer): betrieblicher Aufwand 60,00 €, Entnahme 47,60 €
    const html = zeilen(new Map([[1900, { net: 4_000, tax: 760 }]]), 10_000, { reverseCharge });
    expect(html).toContain("davon betrieblich");
    expect(html).toMatch(/60,00\s€/);
    expect(html).toContain("davon privat (Entnahme)");
    expect(html).toMatch(/47,60\s€/);
  });

  it("steht in den Summen der Belegseite (BelegSummen), nicht nur in der Zeile selbst", () => {
    const html = belegMitPrivatanteil();
    expect(html).toContain("davon betrieblich");
    expect(html).toMatch(/71,40\s€/);
    expect(html).toContain("davon privat (Entnahme)");
    expect(html).toMatch(/47,60\s€/);
  });
});
