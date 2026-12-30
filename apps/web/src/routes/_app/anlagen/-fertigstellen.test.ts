import { ASSET_KINDS, type AssetKind } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { methodChoices } from "../../../components/AssetFormTeile.tsx";

vi.mock("../../../server/functions/assets.ts", () => ({ completeAssetFn: null, getAssetDetail: null }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
import { completionKindPatch } from "./-fertigstellen.tsx";

/*
 * Formular „Fertigstellen“ (#3466): Ein Wechsel der Art zieht Abschreibung und Nutzungsdauer nach wie im AssetForm (kindPatch),
 * mit den Methoden, die die Fertigstellung anbietet (ohne GWG und Sammelposten, Elektro nur bei Fahrzeugen im Einzelunternehmen).
 */
describe("Fertigstellen: Wechsel der Art", () => {
  it("übernimmt Abschreibung und Nutzungsdauer der AfA-Tabelle", () => {
    expect(completionKindPatch("kfz", false)).toEqual({ kind: "kfz", method: "linear", years: "6" });
    expect(completionKindPatch("edv", false)).toEqual({ kind: "edv", method: "digital" });
    // Ohne Vorschlag bleibt keine Nutzungsdauer der vorigen Art stehen
    expect(completionKindPatch("transport", false)).toEqual({ kind: "transport", method: "linear", years: "" });
  });

  it("wählt nur Methoden, die die Fertigstellung anbietet, auch nach Elektro", () => {
    for (const kind of Object.keys(ASSET_KINDS) as AssetKind[]) {
      for (const elektro of [true, false]) expect(methodChoices(kind, true, elektro)).toContain(completionKindPatch(kind, elektro).method);
    }
  });
});
