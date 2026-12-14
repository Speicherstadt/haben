import { describe, expect, it } from "vitest";
import { kindPatch } from "./AssetForm.tsx";
import { methodChoices, rateOptions } from "./AssetFormTeile.tsx";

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
      "Verbrenner; Elektro- und Hybridautos, die vor 2019 angeschafft wurden",
      "Ab 2019 angeschafft: begünstigter Plug-in-Hybrid oder Elektroauto über 70.000 € Listenpreis",
      "Ab 2019 angeschafft: Elektroauto bis 70.000 € Listenpreis",
    ]);
  });

  it("Preisgrenze nach dem Anschaffungsdatum wie electricPriceLimit, ohne Datum allgemein", () => {
    expect(rateOptions(100, "2023-12-31")[2]!.description).toBe("Ab 2019 angeschafft: Elektroauto bis 60.000 € Listenpreis");
    expect(rateOptions(100, "2025-07-01")[2]!.description).toBe("Ab 2019 angeschafft: Elektroauto bis 100.000 € Listenpreis");
    expect(rateOptions(100, "").map((o) => o.description)).toEqual([
      "Verbrenner; Elektro- und Hybridautos, die vor 2019 angeschafft wurden",
      "Ab 2019 angeschafft: begünstigter Plug-in-Hybrid oder Elektroauto über der Preisgrenze",
      "Ab 2019 angeschafft: Elektroauto bis zur Preisgrenze",
    ]);
    expect(rateOptions(100, "").map((o) => o.label)).toEqual(["1 % (Vorschlag)", "0,5 %", "0,25 %"]);
  });
});
