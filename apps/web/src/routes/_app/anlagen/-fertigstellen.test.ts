import { ASSET_KINDS, type AssetKind } from "@haben/core";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../server/functions/assets.ts", () => ({ completeAssetFn: null, getAssetDetail: null }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
import { completionDateError, completionKindPatch, completionMethodChoices, completionStart } from "./-fertigstellen.tsx";

/*
 * Formular „Fertigstellen“ (#3466): Ein Wechsel der Art zieht Abschreibung und Nutzungsdauer nach wie im AssetForm (kindPatch),
 * mit den Methoden, die die Fertigstellung anbietet (ohne GWG, Sammelposten und die AfA für Elektrofahrzeuge).
 */
describe("Fertigstellen: Wechsel der Art", () => {
  it("übernimmt Abschreibung und Nutzungsdauer der AfA-Tabelle", () => {
    expect(completionKindPatch("kfz")).toEqual({ kind: "kfz", method: "linear", years: "6" });
    expect(completionKindPatch("edv")).toEqual({ kind: "edv", method: "digital" });
    // Ohne Vorschlag bleibt keine Nutzungsdauer der vorigen Art stehen
    expect(completionKindPatch("transport")).toEqual({ kind: "transport", method: "linear", years: "" });
  });

  it("wählt nur Methoden, die die Fertigstellung anbietet", () => {
    for (const kind of Object.keys(ASSET_KINDS) as AssetKind[]) expect(completionMethodChoices(kind)).toContain(completionKindPatch(kind).method);
  });
});

describe("Fertigstellen: Methoden", () => {
  it("bietet die AfA für Elektrofahrzeuge nicht an: § 7 Abs. 2a EStG gilt nur für angeschaffte, eine Anlage im Bau ist hergestellt", () => {
    expect(completionMethodChoices("kfz")).toEqual(["linear", "degressiv", "digital"]);
  });
});

describe("Fertigstellen: Vorbelegung", () => {
  it("übernimmt Methode und Nutzungsdauer vom Beleg, ersetzt Elektro durch Methode und Jahre der Art", () => {
    expect(completionStart({ kind: "transport", method: "degressiv", usefulLifeMonths: 132 })).toEqual({ method: "degressiv", years: "11" });
    expect(completionStart({ kind: "kfz", method: "elektro", usefulLifeMonths: null })).toEqual({ method: "linear", years: "6" });
  });
});

describe("Fertigstellen: Tag der Fertigstellung", () => {
  it("meldet am Feld einen Tag in der Zukunft und einen vor den letzten Kosten", () => {
    expect(completionDateError("", "2026-09-20", "2027-02-15")).toMatch(/Trag den Tag ein/);
    expect(completionDateError("2027-02-16", "2026-09-20", "2027-02-15")).toMatch(/in der Zukunft/);
    expect(completionDateError("2026-09-19", "2026-09-20", "2027-02-15")).toBe("Die Fertigstellung liegt vor den letzten Kosten vom 20.09.2026.");
    expect(completionDateError("2026-09-20", "2026-09-20", "2027-02-15")).toBeNull();
    expect(completionDateError("2027-02-15", "2026-09-20", "2027-02-15")).toBeNull();
  });
});
