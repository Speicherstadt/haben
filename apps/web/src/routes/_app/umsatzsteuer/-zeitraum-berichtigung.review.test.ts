import { computeUstva } from "@haben/core";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route } from "./$zeitraum.tsx";

vi.mock("../../../server/functions/eric.ts", () => ({ getElsterAuftrag: {} }));
vi.mock("../../../lib/heute.ts", () => ({ useHeute: () => "2026-11-23" }));
vi.mock("@tanstack/react-router", async (original) => {
  const router = await original<typeof import("@tanstack/react-router")>();
  const { createElement } = await import("react");
  return {
    ...router,
    useNavigate: () => vi.fn(),
    useRouter: () => ({ invalidate: vi.fn() }),
    Link: ({ children }: { children: ReactNode }) => createElement("a", null, children),
  };
});
vi.mock("@tanstack/react-start", async (original) => ({
  ...(await original<typeof import("@tanstack/react-start")>()),
  useServerFn: (fn: unknown) => fn,
}));
vi.mock("../../../server/functions/vat.ts", () =>
  Object.fromEntries(
    [
      "getVatPeriod",
      "getMeinElsterUstvaWerte",
      "saveVatDraft",
      "createVatCorrection",
      "submitVatReturn",
      "saveVatFrequency",
      "saveVatDauerfrist",
      "submitVatDauerfrist",
      "fileVatReturnElsewhere",
    ].map((name) => [name, vi.fn()]),
  ),
);
// Die Karten haben eigene Tests; hier zählt nur, ob und wo sie auf der Seite stehen
vi.mock("../../../components/umsatzsteuer/VatFrequencyCard.tsx", async (original) => ({
  ...(await original<typeof import("../../../components/umsatzsteuer/VatFrequencyCard.tsx")>()),
  VatFrequencyCard: () => createElement("i", { "data-karte": "zeitraum" }),
}));
vi.mock("../../../components/umsatzsteuer/DauerfristCard.tsx", () => ({ DauerfristCard: () => createElement("i", { "data-karte": "dauerfrist" }) }));

const zero = computeUstva({ kz81: 0, kz86: 0, kz66: 0 });

/** Eine Voranmeldung im Entwurf, ohne Buchungen; `current` null = noch nicht angelegt */
function seite(overrides: Record<string, unknown> = {}) {
  const data = {
    period: { year: 2026, month: 10 },
    zmZeitraum: { year: 2026, month: 44 },
    current: null,
    returns: [],
    periods: [{ year: 2026, month: 10 }],
    frequency: { year: 2026, own: [], frequency: "monatlich", inherited: false, previousYearTax: null, suggestion: null },
    dauerfrist: { year: 2026, frequency: "monatlich", active: false, own: null, sent: false, vorschlag: null, submissions: [] },
    mode: "eric",
    herstellerIdConfigured: true,
    companyIssues: [],
    preflight: [],
    periodProblem: null,
    kleinunternehmer: false,
    uebernommen: false,
    kz39: 0,
    figures: {
      ...zero,
      versteuerung: "ist",
      revenue: [],
      inputTax: [],
      reverseCharge: [],
      igErwerb: [],
      kleinunternehmerUmsaetze: [],
      kz48Kleinunternehmer: 0,
    },
    filings: [],
    submissions: [],
    recent: [],
    posten: [],
    dueDate: "2026-11-10",
    today: "2026-11-23",
    ...overrides,
  };
  vi.spyOn(Route, "useLoaderData").mockImplementation(() => data as unknown as ReturnType<typeof Route.useLoaderData>);
  return renderToStaticMarkup(createElement(Route.options.component as ComponentType));
}

afterEach(() => vi.restoreAllMocks());

/*
 * Review, Runde 2: Kleinunternehmer hat das Quartal mit 190 € selbst geschuldeter Steuer gesendet, danach hebt eine Gutschrift sie auf.
 * Über „Berichtigte Anmeldung anlegen“ entsteht der Entwurf der Berichtigung (`createCorrection`), der dann `current` ist. Eine gesendete
 * ist zu berichtigen (§ 153 AO, Kommentar an `KleinunternehmerHinweis`): Auch dann steht dort nicht, es sei keine Voranmeldung nötig.
 */
describe("Review, Runde 2: Berichtigung einer gesendeten Voranmeldung als Kleinunternehmer", () => {
  const gesendet = {
    ...zero,
    kz83: 19_000,
    kz84: 100_000,
    kz85: 19_000,
    id: "gesendet",
    source: "berechnet",
    computed: null,
    status: "sent",
    correctsId: null,
    berichtigt: false,
    smallBusinessRule: true,
    sentAt: new Date("2026-10-05T12:00:00Z"),
    updatedAt: new Date("2026-10-05T12:00:00Z"),
    overrideReason: null,
  };
  const berichtigung = { ...gesendet, id: "berichtigung", status: "draft", correctsId: "gesendet", berichtigt: true, sentAt: null };
  const alsKleinunternehmer = {
    period: { year: 2026, month: 43 },
    periods: [{ year: 2026, month: 43 }],
    kleinunternehmer: true,
    pflichtig: false,
    schuldetSelbst: false,
  };

  it("Entwurf der Berichtigung angelegt: weiter kein Satz, dass keine Voranmeldung nötig sei", () => {
    const html = seite({ ...alsKleinunternehmer, current: berichtigung, returns: [berichtigung, gesendet] });
    expect(html).toContain("Entwurf speichern");
    expect(html).not.toContain("in der Regel keine Voranmeldung");
  });
});
