import { describe, expect, it } from "vitest";
import {
  SAMMELPOSTEN_KOST1,
  SPHAERE_KEYS,
  SPHAEREN_GRUPPEN,
  SPHAEREN_KENNUNGEN,
  sphaerenAktiv,
  sphaerenGruppe,
  sphaerenKennungenText,
  sphaerenKennungProblem,
} from "./sphaeren.ts";

describe("Sphären (#497)", () => {
  it("ordnet jeder Sphäre ihre Standardkennung und weitere Zweck- und Geschäftsbetriebe zu", () => {
    expect(SPHAEREN_KENNUNGEN.ideell).toEqual(["1"]);
    expect(SPHAEREN_KENNUNGEN.vermoegensverwaltung).toEqual(["2"]);
    expect(SPHAEREN_KENNUNGEN.zweckbetrieb).toEqual(["3", "31", "32", "33", "34", "35", "36", "37", "38", "39"]);
    expect(SPHAEREN_KENNUNGEN.wirtschaftlich).toEqual(["4", "41", "42", "43", "44", "45", "46", "47", "48", "49"]);
  });

  it("vergibt jede Kennung höchstens einer Sphäre, den Sammelposten keiner", () => {
    const alle = SPHAERE_KEYS.flatMap((s) => SPHAEREN_KENNUNGEN[s]);
    expect(new Set(alle).size).toBe(alle.length);
    expect(alle).not.toContain(SAMMELPOSTEN_KOST1);
  });

  it("nennt die Kennungen lesbar", () => {
    expect(sphaerenKennungenText("ideell")).toBe("1");
    expect(sphaerenKennungenText("zweckbetrieb")).toBe("3 oder 31 bis 39");
    expect(sphaerenKennungenText("wirtschaftlich")).toBe("4 oder 41 bis 49");
  });

  it("lässt nur Kennungen der gewählten Sphäre zu", () => {
    expect(sphaerenKennungProblem("1", "ideell")).toBeNull();
    expect(sphaerenKennungProblem("31", "zweckbetrieb")).toBeNull();
    expect(sphaerenKennungProblem("49", "wirtschaftlich")).toBeNull();
    expect(sphaerenKennungProblem("3", "ideell")).toBe("Für „Ideeller Bereich“ ist die Kennung 1.");
    expect(sphaerenKennungProblem("41", "zweckbetrieb")).toBe("Für „Zweckbetrieb“ ist die Kennung 3 oder 31 bis 39.");
    expect(sphaerenKennungProblem("30", "zweckbetrieb")).not.toBeNull();
    expect(sphaerenKennungProblem("ZB_SPORT", "zweckbetrieb")).not.toBeNull();
  });

  it("hält den Sammelposten 9 frei von jeder Sphäre", () => {
    expect(sphaerenKennungProblem("9", "ideell")).toBe("Die Kennung 9 ist der Sammelposten und gehört zu keiner Sphäre.");
    expect(sphaerenKennungProblem("9", null)).toBeNull();
  });

  it("lässt Kennungen ohne Sphäre frei", () => {
    expect(sphaerenKennungProblem("KFZ_A", null)).toBeNull();
    expect(sphaerenKennungProblem("1", null)).toBeNull();
  });

  it("gilt nur für eine Kapitalgesellschaft mit eingeschalteten Sphären", () => {
    expect(sphaerenAktiv({ rechtsform: "gmbh", sphaeren: true })).toBe(true);
    expect(sphaerenAktiv({ rechtsform: "ug", sphaeren: true })).toBe(true);
    expect(sphaerenAktiv({ rechtsform: "gmbh", sphaeren: false })).toBe(false);
    expect(sphaerenAktiv({ rechtsform: "einzelunternehmen", sphaeren: true })).toBe(false);
    expect(sphaerenAktiv({ rechtsform: "gbr", sphaeren: true })).toBe(false);
  });
});

describe("Gruppen des Sphärenberichts (#497)", () => {
  const sphaeren = new Map([
    ["1", "ideell"],
    ["31", "zweckbetrieb"],
  ] as const);

  it("ordnet eine Kennung ihrer Sphäre zu und hält Sammelposten, Kennungen ohne Sphäre und leeres KOST1 auseinander", () => {
    expect(sphaerenGruppe("1", sphaeren)).toBe("ideell");
    expect(sphaerenGruppe("31", sphaeren)).toBe("zweckbetrieb");
    expect(sphaerenGruppe("9", sphaeren)).toBe("sammelposten");
    expect(sphaerenGruppe("KFZ_A", sphaeren)).toBe("ohneSphaere");
    expect(sphaerenGruppe(null, sphaeren)).toBe("ohneZuordnung");
  });

  it("lässt eine alte Standardkennung ohne hinterlegte Sphäre unzugeordnet", () => {
    const altbestand = new Map([["31", "zweckbetrieb"]] as const);
    expect(sphaerenGruppe("1", altbestand)).toBe("ohneSphaere");
    expect(sphaerenGruppe("2", altbestand)).toBe("ohneSphaere");
  });

  it("kennt jede Gruppe genau einmal", () => {
    expect(SPHAEREN_GRUPPEN).toEqual(["ideell", "vermoegensverwaltung", "zweckbetrieb", "wirtschaftlich", "sammelposten", "ohneSphaere", "ohneZuordnung"]);
  });
});
