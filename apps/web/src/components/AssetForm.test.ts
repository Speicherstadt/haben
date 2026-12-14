import { describe, expect, it } from "vitest";
import { kindPatch, privateUseShown } from "./AssetForm.tsx";
import { methodChoices } from "./AssetFormTeile.tsx";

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

describe("Abschnitt „Private Nutzung“ im Anlageformular (#3146)", () => {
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
