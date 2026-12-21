import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Data } from "../../../components/jahreserklaerung/typen.ts";
import { EstSection } from "./-jahr-est.tsx";
import { EuerSection, History } from "./-jahr-teile.tsx";

vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
}));
vi.mock("../../../server/functions/annual.ts", () => ({ getMeinElsterWerte: vi.fn(), saveAnnualFigures: vi.fn() }));
vi.mock("../../../server/functions/assets.ts", () => ({ bookDepreciationFn: vi.fn() }));
vi.mock("./-jahr-senden.tsx", () => ({
  FORM_LABEL: {},
  SubmitPanel: ({ betrieb }: { betrieb?: { name: string } }) => createElement("i", null, `Abgabe ${betrieb?.name}`),
}));
vi.mock("../../../components/AfaBuchen.tsx", () => ({
  useAfaBuchen: () => ({ titel: "AfA buchen", busy: false, notice: null, oeffnen: () => {}, rueckfrage: null }),
}));
vi.mock("../../../components/jahreserklaerung/ErklaerteZeilen.tsx", () => ({ ErklaerteZeilen: () => null }));
vi.mock("../../../components/jahreserklaerung/EuerTabelle.tsx", () => ({ EuerTabelle: () => null }));

/*
 * Anlage EÜR je Betrieb (#484, Stufe 3-5): Der Schalter „Anlage EÜR für“ wählt einen Betrieb oder Gesamt; die Karte trägt den Namen des
 * Betriebs. Die Einkommensteuer zeigt den Gewinn je Betrieb und bietet das Kopieren des Gesamtgewinns nicht an.
 */

const zeilen = { einnahmen: [], ausgaben: [], privat: [], korrekturen: [] };
const betrieb = (id: string, name: string, sent: object | null) => ({
  betrieb: { id, name, einkunftsart: "selbstaendig" },
  einnahmen: 0,
  ausgaben: 0,
  gewinn: 1000,
  anlagen: [],
  issues: [],
  erklaert: {},
  sent,
  submitted: null,
  iabBerichtigung: false,
  afaBuchen: null,
  ohneZuordnung: 0,
});

const data = (betriebe: object[]) =>
  ({
    year: 2025,
    laufend: false,
    rechtsform: "einzelunternehmen",
    herstellerIdConfigured: false,
    arbeitszimmerAufstellung: false,
    euerRows: zeilen,
    euerBetriebe: betriebe.map((b) => ({ id: (b as { betrieb: { id: string } }).betrieb.id, euerRows: zeilen })),
    euer: { einnahmen: 0, ausgaben: 0, gewinn: 2000, anlagen: [], issues: [], erklaert: {}, sent: null, submitted: null, afaBuchen: null, betriebe },
  }) as unknown as Data;

describe("Anlage EÜR je Betrieb auf der Seite (#484)", () => {
  it("zeigt den Schalter und beginnt beim ersten Betrieb ohne Abgabe", () => {
    const html = renderToStaticMarkup(
      createElement(EuerSection, { data: data([betrieb("a", "Beratung", { createdAt: "2026-03-01T10:00:00Z" }), betrieb("b", "Photovoltaik", null)]) }),
    );
    expect(html).toContain("Anlage EÜR für");
    expect(html).toContain("Anlage EÜR Photovoltaik");
    expect(html).not.toContain("Anlage EÜR Beratung");
    expect(html).toContain("Abgabe Photovoltaik");
  });

  it("beginnt bei Gesamt, wenn alle Betriebe abgegeben sind, und bietet dort keine Abgabe an", () => {
    const sent = { createdAt: "2026-03-01T10:00:00Z" };
    const html = renderToStaticMarkup(createElement(EuerSection, { data: data([betrieb("a", "Beratung", sent), betrieb("b", "Photovoltaik", sent)]) }));
    expect(html).toContain("Anlage EÜR Gesamt");
    expect(html).toContain("Die Anlage EÜR geht je Betrieb raus");
    expect(html).not.toContain("Abgabe ");
  });

  it("zeigt in der Einkommensteuer den Gewinn je Betrieb ohne Kopieren", () => {
    const est = {
      einkunftsart: null,
      taetigkeit: "",
      gewinn: 3000,
      gewinnermittlung: "euer",
      uebergang: 0,
      issues: [],
      betriebe: [
        { name: "Beratung", einkunftsart: "selbstaendig", gewinn: 1000 },
        { name: "Photovoltaik", einkunftsart: "gewerbe", gewinn: 2000 },
      ],
    } as unknown as NonNullable<Data["est"]>;
    const html = renderToStaticMarkup(createElement(EstSection, { year: 2025, est, laufend: false }));
    expect(html).toContain("Anlage S: Beratung");
    expect(html).toContain("Anlage G: Photovoltaik");
    expect(html).toContain("je Betrieb in Mein ELSTER");
    expect(html).not.toContain("Mein ELSTER öffnen");
  });

  // Selbstprüfung 3-5, Befund 4: Im Verlauf stehen die Übermittlungen der Betriebe als gleiche Zeilen „Anlage EÜR“ untereinander; welcher Betrieb
  // gemeint ist, sieht man nicht
  it("Review 3-5: nennt im Verlauf den Betrieb einer Anlage EÜR", () => {
    const eintrag = (id: string, betriebId: string) => ({
      id,
      betriebId,
      form: "euer",
      kind: "send",
      ok: true,
      code: 0,
      message: "",
      correctsId: null,
      transferTicket: null,
      hasPdf: false,
      createdAt: "2026-03-01T10:00:00Z",
    });
    const d = {
      ...data([betrieb("a", "Beratung", null), betrieb("b", "Photovoltaik", null)]),
      history: [eintrag("1", "a"), eintrag("2", "b")],
    } as unknown as Data;
    const html = renderToStaticMarkup(createElement(History, { data: d }));
    expect(html).toContain("Beratung");
    expect(html).toContain("Photovoltaik");
  });
});
