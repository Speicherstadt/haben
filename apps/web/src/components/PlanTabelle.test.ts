import type { PlanZeile } from "@haben/core";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlanAusgenommen } from "./PlanAusgenommen.tsx";
import { PlanTabelle } from "./PlanTabelle.tsx";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));

const z = (teil: Partial<PlanZeile> & Pick<PlanZeile, "kostenart" | "betraege">): PlanZeile => ({
  ...{ herkunft: "vorjahr", herkunftId: null, bezeichnung: "", basis: null, ausgenommen: null },
  ...teil,
});
const GRUND = "Nur in einem Monat und mehr als ein Viertel der Kostenart";
const POLICE = z({ kostenart: "versicherungen", herkunftId: "p", bezeichnung: "Haftpflicht AG", betraege: [90_000], ausgenommen: GRUND });

type Klick = ((zeile: PlanZeile) => void) | undefined;
const ausgenommen = (onUebernehmen: Klick) =>
  renderToStaticMarkup(createElement(PlanAusgenommen, { form: "form43", zeilen: [POLICE], busy: false, onUebernehmen }));
/** Die Planung mit geöffneter Zeile „Steuern, Versicherungen, Beiträge“ */
const tabelle = (zeilen: PlanZeile[], onAusnehmen: Klick) =>
  renderToStaticMarkup(
    createElement(PlanTabelle, {
      ...{ form: "form43", zeilen, monate: ["2027-01-01"], titel: "Plan 2027", jahr: "2027", offen: "steuernVersicherungenBeitraege", onAusnehmen, busy: false },
    }),
  );

describe("Tabellen der Planung (#1611)", () => {
  it("bietet Einmaliges mit Grund zum Übernehmen an, wer nur liest, sieht keinen Knopf", () => {
    const html = ausgenommen(() => {});
    expect(html).toContain('aria-label="Haftpflicht AG übernehmen"');
    expect(html).toContain(GRUND);
    expect(ausgenommen(undefined)).not.toContain("<button");
  });

  it("lässt nur einzeln Übernommenes wieder ausnehmen", () => {
    const zeilen = [{ ...POLICE, ausgenommen: null }, z({ kostenart: "versicherungen", betraege: [12_000] })];
    expect(tabelle(zeilen, () => {}).match(/nicht einplanen"/g)).toHaveLength(1);
    expect(tabelle(zeilen, undefined)).not.toContain("<button");
  });
});
