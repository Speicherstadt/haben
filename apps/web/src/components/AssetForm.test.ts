import type { AssetKind } from "@haben/core";
import { describe, expect, it } from "vitest";
import { kindPatch, type AssetFormValues } from "./AssetForm.tsx";
import { methodChoices } from "./AssetFormTeile.tsx";
import { assetState, readAsset, type AssetState } from "./asset-form-lesen.ts";

const pkw: AssetFormValues = {
  name: "VW Passat",
  kind: "kfz",
  method: "linear",
  acquisitionDate: "2026-03-15",
  cost: 3_000_000,
  usefulLifeMonths: 72,
  degressiveRate: null,
  linearFromYear: null,
  memoValue: false,
  openingDate: "",
  openingBookValue: 0,
  kost1Id: "1ba4a840-cc02-49a4-90be-c13c2fb4c389",
  disposalDate: null,
  disposalWithdrawal: null,
  privateUse: { listPrice: 4_000_000, drive: "verbrenner", rate: 100, vat: true },
  note: "",
};

/** Wie chooseKind in AssetForm: je gewählter Art set(kindPatch(kind, v.kind)) */
function waehle(start: AssetState, arten: AssetKind[]): AssetState {
  const v = { ...start };
  for (const kind of arten) Object.assign(v, kindPatch(kind, v.kind));
  return v;
}

describe("Wahl der Art im Anlageformular (#312)", () => {
  it("Fahrzeug schlägt sechs Jahre vor, Sonstige Transportmittel lässt sie nicht stehen", () => {
    expect(kindPatch("kfz")).toMatchObject({ kind: "kfz", method: "linear", years: "6" });
    expect(kindPatch("transport")).toEqual({ kind: "transport", method: "linear", years: "" });
  });

  it("nimmt das Häkchen „privat genutzt“ bei jedem Wechsel der Art zurück (#530)", () => {
    // Sonst würde aus „Auch privat genutzt“ eines Pkw unbemerkt „Fahrrad oder E-Bike, auch privat genutzt“
    expect(kindPatch("transport", "kfz")).toMatchObject({ privateUsed: false });
    expect(kindPatch("kfz", "transport")).toMatchObject({ privateUsed: false });
    expect(kindPatch("kfz", "kfz")).not.toHaveProperty("privateUsed");
  });

  it("auch wenn die Wahl über andere Arten führt: Pfeiltasten im Auswahlfeld, Fehlgriff (Review in PR #3127)", () => {
    const pfeiltasten = waehle(assetState(pkw), ["edv", "buero", "sonstiges", "transport"]);
    expect(pfeiltasten.kind).toBe("transport");
    // Nutzungsdauer neu eintragen, wie nach jedem Wechsel der Art (#312); dann darf keine Fahrrad-Privatnutzung entstehen
    expect(readAsset({ ...pfeiltasten, years: "7" }, false).values?.privateUse).toBeNull();
    expect(waehle(assetState(pkw), ["sonstiges", "transport"]).privateUsed).toBe(false);
  });

  it("Elektro-AfA (§ 7 Abs. 2a EStG) nur bei Fahrzeugen, nicht bei sonstigen Transportmitteln", () => {
    expect(methodChoices("kfz", false, true)).toContain("elektro");
    expect(methodChoices("transport", false, true)).not.toContain("elektro");
    expect(methodChoices("kfz", false, false)).not.toContain("elektro");
  });
});
