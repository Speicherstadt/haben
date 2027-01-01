import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { submit } = vi.hoisted(() => ({ submit: vi.fn(async (_: { data: Record<string, unknown> }) => ({ auftrag: "1" })) }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: vi.fn(async () => {}) }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("../../server/functions/eric.ts", () => ({
  getElsterAuftrag: async () => ({ status: "fertig", ergebnis: { ok: true, code: 0, message: "OK", transferTicket: null, euerHinweis: null } }),
}));
vi.mock("../../server/functions/vat.ts", () => ({ saveVatDauerfrist: vi.fn(), submitVatDauerfrist: submit }));
import { useDauerfristFormular, vorbelegterBetrag, type DauerfristFormular, type Overview } from "./dauerfrist-formular.ts";

const juni = { year: 2026, month: 6 };
const abJuni = {
  year: 2026,
  frequency: "monatlich",
  beginn: juni,
  termin: { zeitraum: juni, datum: "2026-07-10" },
  active: false,
  zeitraeume: [{ period: juni, fromMonth: null, termin: "2026-07-10" }],
  own: null,
  sent: false,
  vorschlag: null,
  anbieten: false,
  submissions: [],
  unklar: null,
} satisfies Overview;
const vorschlag: Overview["vorschlag"] = { betrag: 174_500, vorauszahlungen: 1_919_500, angerechnet: 0, months: 12, periods: 12, fehlend: [] };

/** Reicht das Formular aus dem Hook nach außen */
function Halter({ overview, gib }: { overview: Overview; gib: (formular: DauerfristFormular) => void }) {
  gib(useDauerfristFormular(overview));
  return null;
}

/** Das Formular, wie die Karte es beim ersten Zeichnen bekommt */
function formular(overview: Overview): DauerfristFormular {
  const erhalten: DauerfristFormular[] = [];
  renderToStaticMarkup(createElement(Halter, { overview, gib: (f) => erhalten.push(f) }));
  return erhalten[0]!;
}

describe("Dauerfristverlängerung: Der Antrag nennt dem Server den Beginn, den die Seite zeigt (#2788)", () => {
  beforeEach(() => submit.mockClear());

  // Ohne ihn merkte der Server nicht, wenn seit dem Laden ein Termin verstrichen ist und der Antrag erst später gilt
  it.each([
    ["Juni", abJuni],
    ["3. Quartal", { ...abJuni, frequency: "vierteljaehrlich", beginn: { year: 2026, month: 43 }, termin: null }],
  ] as [string, Overview][])("%s", async (_, overview) => {
    await formular(overview).senden("validate");
    expect(submit).toHaveBeenCalledOnce();
    expect(submit.mock.calls[0]![0].data).toMatchObject({ year: 2026, kind: "validate", gezeigterBeginn: overview.beginn!.month });
  });
});

// Unberührt folgt das Feld der Übersicht, auch nach einem Wechsel des Voranmeldungszeitraums neben der Karte
describe("Dauerfristverlängerung: vorbelegter Betrag (#2788)", () => {
  it("steht im Formular, solange niemand etwas eingibt", () => {
    expect(formular({ ...abJuni, vorschlag })).toMatchObject({ amount: "1.745,00", betrag: 174_500 });
  });

  it("mit Sondervorauszahlung im Antrag der Vorschlag, ohne Vorschlag 0,00", () => {
    expect(vorbelegterBetrag({ ...abJuni, vorschlag })).toBe("1.745,00");
    expect(vorbelegterBetrag(abJuni)).toBe("0,00");
  });

  it("eingetragener Betrag vor dem Vorschlag", () => {
    const own = { year: 2026, active: true, sondervorauszahlung: 240_000, fromMonth: 6 };
    expect(vorbelegterBetrag({ ...abJuni, active: true, own, vorschlag })).toBe("2.400,00");
  });

  it("leer, wenn der Antrag ihn nicht meldet: vierteljährlich oder zu spät", () => {
    expect(vorbelegterBetrag({ ...abJuni, frequency: "vierteljaehrlich", termin: null, vorschlag })).toBe("");
    expect(vorbelegterBetrag({ ...abJuni, beginn: null, vorschlag })).toBe("");
  });
});
