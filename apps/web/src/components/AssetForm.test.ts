import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AssetForm, type AssetFormValues, kindPatch, privateUseShown } from "./AssetForm.tsx";
import { batteryShown } from "./AssetBattery.tsx";
import { AssetBasics, AssetDepreciation, methodChoices, rateHint, rateOptions } from "./AssetFormTeile.tsx";
import { assetState } from "./asset-form-lesen.ts";

describe("Wahl der Art im Anlageformular (#312)", () => {
  it("Fahrzeug schlägt sechs Jahre vor, Sonstige Transportmittel lässt sie nicht stehen", () => {
    expect(kindPatch("kfz")).toMatchObject({ kind: "kfz", method: "linear", years: "6" });
    expect(kindPatch("transport")).toEqual({ kind: "transport", method: "linear", years: "" });
  });

  it("Elektro-AfA (§ 7 Abs. 2a EStG) nur bei Fahrzeugen, nicht bei sonstigen Transportmitteln", () => {
    expect(methodChoices("kfz", false, true)).toContain("elektro");
    expect(methodChoices("transport", false, true)).not.toContain("elektro");
    expect(methodChoices("kfz", false, false)).not.toContain("elektro");
  });
});

describe("Satz je Monat der Privatnutzung (#3148)", () => {
  it("nennt je Satz, wofür er gilt, und markiert den Vorschlag in der Bezeichnung", () => {
    const options = rateOptions(25, "2025-03-01");
    expect(options.map((o) => [o.value, o.label])).toEqual([
      ["100", "1 %"],
      ["50", "0,5 %"],
      ["25", "0,25 % (Vorschlag)"],
    ]);
    expect(options.map((o) => o.description)).toEqual([
      "Verbrenner, Hybride ohne Begünstigung und jedes Auto, das vor 2019 angeschafft wurde",
      "Ab 2019 angeschafft: begünstigter Plug-in-Hybrid oder Elektroauto über 70.000\u00a0€ Listenpreis",
      "Ab 2019 angeschafft: Elektroauto bis 70.000\u00a0€ Listenpreis",
    ]);
  });

  it("Preisgrenze nach dem Anschaffungsdatum wie electricPriceLimit, ohne Datum allgemein", () => {
    expect(rateOptions(100, "2023-12-31")[2]!.description).toBe("Ab 2019 angeschafft: Elektroauto bis 60.000\u00a0€ Listenpreis");
    expect(rateOptions(100, "2025-07-01")[2]!.description).toBe("Ab 2019 angeschafft: Elektroauto bis 100.000\u00a0€ Listenpreis");
    expect(rateOptions(100, "").map((o) => o.description)).toEqual([
      "Verbrenner, Hybride ohne Begünstigung und jedes Auto, das vor 2019 angeschafft wurde",
      "Ab 2019 angeschafft: begünstigter Plug-in-Hybrid oder Elektroauto über der Preisgrenze",
      "Ab 2019 angeschafft: Elektroauto bis zur Preisgrenze",
    ]);
    expect(rateOptions(100, "").map((o) => o.label)).toEqual(["1 % (Vorschlag)", "0,5 %", "0,25 %"]);
  });
});

describe("Sperre von Art und Abschreibung als Select (#3148)", () => {
  const initial: AssetFormValues = {
    name: "Transporter",
    kind: "kfz",
    method: "degressiv",
    acquisitionDate: "2024-04-10",
    cost: 4_000_000,
    usefulLifeMonths: 72,
    degressiveRate: null,
    linearFromYear: null,
    memoValue: false,
    openingDate: "",
    openingBookValue: 0,
    kost1Id: null,
    disposalDate: null,
    disposalWithdrawal: null,
    privateUse: null,
    note: "",
  };
  const v = assetState(initial);
  const keep = () => undefined;
  const noError = () => undefined;
  /** Die Knöpfe mit role="combobox" im statischen HTML, je mit der Angabe, ob er gesperrt ist */
  const comboboxes = (html: string) => [...html.matchAll(/<button[^>]*role="combobox"[^>]*>/g)].map(([tag]) => /\sdisabled=""/.test(tag));

  it("Art: bei gesperrter Anlage (gebucht oder aus dem Beleg) gesperrt, sonst frei", () => {
    const basics = (locked: boolean) =>
      renderToStaticMarkup(createElement(AssetBasics, { v, set: keep, error: noError, chooseKind: keep, locked, costCenters: [], costCenterLocked: false }));
    expect(comboboxes(basics(true))).toEqual([true]);
    expect(comboboxes(basics(false))).toEqual([false]);
  });

  it("Abschreibung: gebucht gesperrt, bei der Beleg-Anlage vor der ersten AfA (lifeEditable) frei", () => {
    const depreciation = (locked: boolean, lifeEditable: boolean) =>
      renderToStaticMarkup(
        createElement(AssetDepreciation, {
          v,
          set: keep,
          error: noError,
          locked,
          lifeEditable,
          switchEditable: false,
          elektroOffered: true,
          showOpening: false,
          lifeMonths: 72,
        }),
      );
    expect(comboboxes(depreciation(true, false))).toEqual([true]);
    expect(comboboxes(depreciation(true, true))).toEqual([false]);
    expect(comboboxes(depreciation(false, true))).toEqual([false]);
  });
});

describe("Abschnitt „Privatnutzung“ im Anlageformular (#3146)", () => {
  const fahrzeug = { kind: "kfz", available: true, locked: false, used: false } as const;

  it("nur bei Fahrzeugen und nicht in GmbH oder UG", () => {
    expect(privateUseShown(fahrzeug)).toBe(true);
    expect(privateUseShown({ ...fahrzeug, kind: "buero" })).toBe(false);
    expect(privateUseShown({ ...fahrzeug, available: false })).toBe(false);
  });

  it("nach der ersten Buchung nur, wenn das Fahrzeug privat genutzt wird: kein leeres, gesperrtes Kästchen", () => {
    expect(privateUseShown({ ...fahrzeug, locked: true, used: true })).toBe(true);
    expect(privateUseShown({ ...fahrzeug, locked: true, used: false })).toBe(false);
    expect(privateUseShown({ ...fahrzeug, locked: false, used: true })).toBe(true);
  });
});

describe("Formular einer Anlage wie auf ihrer Seite: Abschnitt „Privatnutzung“ (#3146)", () => {
  const wagen: AssetFormValues = {
    name: "Prüfwagen",
    kind: "kfz",
    method: "linear",
    acquisitionDate: "2024-03-15",
    cost: 3_600_000,
    usefulLifeMonths: 72,
    degressiveRate: null,
    linearFromYear: null,
    memoValue: false,
    openingDate: "2024-03-15",
    openingBookValue: 3_600_000,
    kost1Id: null,
    disposalDate: null,
    disposalWithdrawal: null,
    privateUse: null,
    note: "",
  };
  const privat: AssetFormValues = { ...wagen, privateUse: { listPrice: 4_800_000, drive: "verbrenner", rate: 100, vat: true } };

  /** Props wie auf der Seite einer Anlage (anlagen/$id.tsx): `locked` ist dort `booked || fromDocument`, `privateUseLocked` nur `booked` */
  function zeichne(initial: AssetFormValues, { booked, fromDocument }: { booked: boolean; fromDocument: boolean }) {
    return renderToStaticMarkup(
      createElement(AssetForm, {
        initial,
        locked: booked || fromDocument,
        lifeEditable: !booked,
        switchEditable: false,
        privateUseLocked: booked,
        privateUseAvailable: true,
        elektroOffered: true,
        showOpening: !fromDocument,
        costCenters: [],
        costCenterLocked: booked,
        submitLabel: "Speichern",
        busy: false,
        onSubmit: () => {},
      }),
    );
  }

  it("gebuchtes Fahrzeug ohne Privatnutzung: kein Abschnitt", () => {
    expect(zeichne(wagen, { booked: true, fromDocument: false })).not.toContain('id="asset-private-use"');
  });

  it("gebuchtes Fahrzeug mit Privatnutzung: Abschnitt bleibt, angehakt und gesperrt", () => {
    expect(zeichne(privat, { booked: true, fromDocument: false })).toMatch(
      /<h3 id="asset-private-use">Privatnutzung<\/h3><fieldset [^>]*disabled=""><div class="checkbox-hinted"><label class="checkbox"><input type="checkbox" checked=""/,
    );
  });

  it("Fahrzeug aus einem Beleg vor der ersten AfA ohne Privatnutzung: Abschnitt zum Ankreuzen, nicht gesperrt", () => {
    expect(zeichne(wagen, { booked: false, fromDocument: true })).toMatch(
      /<h3 id="asset-private-use">Privatnutzung<\/h3><fieldset class="stack fieldset-plain" style="gap:12px;"><div class="checkbox-hinted"><label class="checkbox"><input type="checkbox" aria-describedby="private-use-hint"\/>/,
    );
  });
});

describe("Batteriefelder bei gesperrter Privatnutzung (#3132)", () => {
  const angeboten = { offered: true, deduction: null, firstRegistration: "2018" };

  it("zeigt sie bei einer gebuchten Anlage nur mit gespeicherter Kapazität, nicht leer und gesperrt (DESIGN.md, Sprache und Umfang, Regel 2)", () => {
    expect(batteryShown(angeboten, false, "")).toBe(true);
    expect(batteryShown(angeboten, true, "")).toBe(false);
    expect(batteryShown(angeboten, true, "25,4")).toBe(true);
    expect(batteryShown({ ...angeboten, offered: false }, false, "25,4")).toBe(false);
  });
});

describe("Hinweis am Satz beim Plug-in-Hybrid (#3132)", () => {
  it("nennt die Bedingung für 0,5 %, wo Haben sie vorschlägt, nicht beim Hybrid von vor 2019 und nicht bei anderen Antrieben", () => {
    expect(rateHint("hybrid", 50)).toBe("0,5 % nur bei höchstens 50 g CO₂/km oder genug elektrischer Reichweite, sonst stell 1 % ein.");
    expect(rateHint("hybrid", 100)).toBeUndefined();
    expect(rateHint("elektro", 50)).toBeUndefined();
  });
});
