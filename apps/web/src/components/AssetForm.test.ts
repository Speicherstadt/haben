import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { type AssetFormValues, kindPatch } from "./AssetForm.tsx";
import { AssetBasics, AssetDepreciation, methodChoices, rateOptions } from "./AssetFormTeile.tsx";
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
