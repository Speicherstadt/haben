import { describe, expect, it, vi } from "vitest";
import type { LineState } from "./RecurringLines.tsx";

/*
 * Kundenwechsel in einer Vorlage (#2512): Eine neue Vorlage folgt der Vorgabe des Kunden; selbst gewählt oder schon
 * gespeichert bleibt die Umsatzsteuer. Ohne DOM: useState hält den Wert in einer Variablen, Updates gelten sofort.
 */

const zustand = vi.hoisted(() => ({ werte: [] as unknown[], index: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (init: unknown) => {
    const i = zustand.index++;
    if (!(i in zustand.werte)) zustand.werte[i] = init;
    return [zustand.werte[i], (neu: unknown) => (zustand.werte[i] = typeof neu === "function" ? (neu as (p: unknown) => unknown)(zustand.werte[i]) : neu)];
  },
}));

const { useVorlageSteuer } = await import("./use-vorlage-steuer.ts");
type Form = Parameters<typeof useVorlageSteuer>[0]["v"];

const contacts = [
  { id: "bau", taxTreatment: "bauleistung_13b" as const, taxExemption: null },
  { id: "ohne", taxTreatment: null, taxExemption: null },
  { id: "lang", taxTreatment: null, taxExemption: null, paymentTermDays: 60 },
  { id: "englisch", taxTreatment: null, taxExemption: null, language: "en" as const },
];
const articles = [{ number: "W-100", description: "Wartung", detail: "", descriptionEn: "Maintenance", detailEn: "" }];

/** Eine Vorlage mit Formular- und Positionsstand; `hook()` rendert neu, wie React nach jedem Update */
function vorlage(gespeichert: boolean, kleinunternehmer = false) {
  zustand.werte = [];
  let v = {
    contactId: gespeichert ? "ohne" : "",
    taxTreatment: kleinunternehmer ? "kleinunternehmer" : "regulaer",
    taxDetails: null,
    exemptionReason: "",
    paymentTermDays: gespeichert ? "21" : "14",
  } as unknown as Form;
  let lines = [{ taxRate: 1900, itemNumber: "W-100", description: "Wartung", detail: "" }] as unknown as LineState[];
  const hook = () => {
    zustand.index = 0;
    return useVorlageSteuer({
      gespeichert,
      contacts,
      articles,
      kleinunternehmer,
      firmenZahlungsziel: 14,
      v,
      set: (patch) => (v = { ...v, ...patch }),
      setLines: (neu) => (lines = typeof neu === "function" ? neu(lines) : neu),
    });
  };
  return {
    hook,
    ziel: () => v.paymentTermDays,
    text: () => lines[0]!.description,
    tippe: (description: string) => (lines = lines.map((l) => ({ ...l, description }))),
    stand: () => ({ taxTreatment: v.taxTreatment, contactId: v.contactId, rates: lines.map((l) => (l as unknown as { taxRate: number }).taxRate) }),
  };
}

describe("Vorlage: Umsatzsteuer beim Kundenwechsel (#2512)", () => {
  it("eine neue Vorlage übernimmt die Vorgabe § 13b mit 0 %, ein Kunde ohne Vorgabe bringt Regulär und 19 % zurück", () => {
    const { hook, stand } = vorlage(false);
    hook().chooseContact("bau");
    expect(stand()).toEqual({ taxTreatment: "bauleistung_13b", contactId: "bau", rates: [0] });
    hook().chooseContact("ohne");
    expect(stand()).toEqual({ taxTreatment: "regulaer", contactId: "ohne", rates: [1900] });
  });

  it.each([
    ["Umsatzsteuer", { taxTreatment: "steuerfrei" }, "steuerfrei"],
    ["Vorschrift und Angaben", { taxDetails: { exemption: null, ancillary: null, foreignPlace: null, assetDisposal: false } }, "regulaer"],
    ["Hinweis", { exemptionReason: "Eigener Hinweis" }, "regulaer"],
  ] as const)("selbst gewählt (%s) bleibt die Umsatzsteuer beim Kundenwechsel", (_name, patch, erwartet) => {
    const { hook, stand } = vorlage(false);
    hook().setAbschnitte(patch as never);
    hook().chooseContact("bau");
    expect(stand()).toEqual({ taxTreatment: erwartet, contactId: "bau", rates: [1900] });
  });

  it("eine gespeicherte Vorlage behält ihre Umsatzsteuer", () => {
    const { hook, stand } = vorlage(true);
    hook().chooseContact("bau");
    expect(stand()).toEqual({ taxTreatment: "regulaer", contactId: "bau", rates: [1900] });
  });

  it("nach dem Wechsel zur Kleinunternehmerregelung gilt § 19 statt der Vorgabe § 13b, mit Hinweis (#3502)", () => {
    const { hook, stand } = vorlage(false, true);
    hook().chooseContact("bau");
    expect(stand()).toEqual({ taxTreatment: "kleinunternehmer", contactId: "bau", rates: [0] });
    expect(hook().vorgabeHinweis).toContain("gilt nicht, weil du die Kleinunternehmerregelung nutzt");
    hook().chooseContact("ohne");
    expect(hook().vorgabeHinweis).toBeUndefined();
  });

  it("ohne Hinweis, wenn die Vorgabe passt oder die Umsatzsteuer der Vorlage feststeht (#3502)", () => {
    const passt = vorlage(false).hook;
    passt().chooseContact("bau");
    expect(passt().vorgabeHinweis).toBeUndefined();
    const gespeichert = vorlage(true, true).hook;
    gespeichert().chooseContact("bau");
    expect(gespeichert().vorgabeHinweis).toBeUndefined();
  });
});

describe("Vorlage: Zahlungsziel beim Kundenwechsel (#2585)", () => {
  it("eine neue Vorlage nimmt das Ziel des Kunden, ein Kunde ohne eigenes bringt das aus den Firmendaten zurück", () => {
    const { hook, ziel } = vorlage(false);
    hook().chooseContact("lang");
    expect(ziel()).toBe("60");
    hook().chooseContact("ohne");
    expect(ziel()).toBe("14");
  });

  it("selbst eingetragen bleibt es, auch wenn die Umsatzsteuer weiter dem Kunden folgt", () => {
    const { hook, ziel, stand } = vorlage(false);
    hook().setAbschnitte({ paymentTermDays: "30" });
    hook().chooseContact("lang");
    expect(ziel()).toBe("30");
    hook().chooseContact("bau");
    expect(stand().taxTreatment).toBe("bauleistung_13b");
  });

  it("folgt dem Kunden auch, wenn die Umsatzsteuer selbst gewählt ist", () => {
    const { hook, ziel } = vorlage(false);
    hook().setAbschnitte({ taxTreatment: "steuerfrei" });
    hook().chooseContact("lang");
    expect(ziel()).toBe("60");
  });

  it("eine gespeicherte Vorlage behält ihr Ziel", () => {
    const { hook, ziel } = vorlage(true);
    hook().chooseContact("lang");
    expect(ziel()).toBe("21");
  });
});

describe("Vorlage: Sprache der Artikeltexte beim Kundenwechsel (#3826)", () => {
  it.each([false, true])("eine Position aus dem Katalog folgt der Sprache des Kunden (gespeichert: %s)", (gespeichert) => {
    const { hook, text } = vorlage(gespeichert);
    expect(hook().language).toBe("de");
    hook().chooseContact("englisch");
    expect([hook().language, text()]).toEqual(["en", "Maintenance"]);
    hook().chooseContact("lang");
    expect([hook().language, text()]).toEqual(["de", "Wartung"]);
  });

  it("ein eigener Text bleibt", () => {
    const { hook, text, tippe } = vorlage(false);
    tippe("Wartung im Altbau");
    hook().chooseContact("englisch");
    expect(text()).toBe("Wartung im Altbau");
  });

  it("ein gerade angelegter Kunde steht noch nicht in der Liste, seine Sprache gilt trotzdem", () => {
    const { hook, text } = vorlage(false);
    hook().chooseContact("neu", { language: "en" });
    expect([hook().language, text()]).toEqual(["en", "Maintenance"]);
  });
});
