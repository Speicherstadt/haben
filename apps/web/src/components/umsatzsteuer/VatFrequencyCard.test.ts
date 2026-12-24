import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: vi.fn() }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("../../server/functions/vat.ts", () => ({ saveVatFrequency: vi.fn() }));
import { VatFrequencyCard } from "./VatFrequencyCard.tsx";

type Overview = ComponentProps<typeof VatFrequencyCard>["frequency"];

const karte = (stand: Partial<Overview>) =>
  renderToStaticMarkup(
    createElement(VatFrequencyCard, {
      frequency: { year: 2027, own: [], frequency: "monatlich", inherited: false, previousYearTax: null, taetigkeitAb: null, suggestion: null, ...stand },
    }),
  ).replaceAll("\u00a0", " ");

describe("Voranmeldungszeitraum: Text zum Vorschlag (#3892)", () => {
  it("älterer Betrieb ohne Buchungen im Vorjahr: maßgeblich ist die Steuer des Vorjahres (§ 18 Abs. 2 Satz 1 bis 3 UStG)", () => {
    const html = karte({ taetigkeitAb: 2019 });
    expect(html).toContain("Ohne Buchungen im Vorjahr kein Vorschlag; maßgeblich ist die Steuer 2026.");
    expect(html).not.toContain("voraussichtliche");
  });

  // Satz 6: Nur 2021 bis 2026 zählt im Gründungsjahr die voraussichtliche Steuer (Abschn. 18.7 Abs. 5 Satz 4 UStAE)
  it("bis 2026 bei Gründung im Jahr selbst: die voraussichtliche Steuer", () => {
    expect(karte({ year: 2026, taetigkeitAb: 2026 })).toContain("maßgeblich ist die Steuer 2025, bei Gründung 2026 die voraussichtliche Steuer 2026.");
  });

  it("Jahr vor dem Beginn der Tätigkeit: nennt den Grund", () => {
    const html = karte({ year: 2026, taetigkeitAb: 2027 });
    expect(html).toContain("Kein Vorschlag: Die Tätigkeit beginnt erst 2027.");
    expect(html).not.toContain("Ohne Buchungen im Vorjahr");
  });

  it("unvollständig: der Hinweis steht als eigener Absatz unter dem Vorschlag", () => {
    const suggestion = {
      frequency: "vierteljaehrlich",
      reason: "Steuer 2026: 3.800 €.",
      unvollstaendig: "Unvollständig: Buchungen erst ab Juli 2026.",
    } as const;
    const html = karte({ previousYearTax: 380_000, taetigkeitAb: 2019, suggestion });
    expect(html).toMatch(/Steuer 2026: 3\.800 €\.<\/p><p[^>]*>Unvollständig: Buchungen erst ab Juli 2026\.<\/p>/);
    expect(karte({ previousYearTax: 380_000, suggestion: { ...suggestion, unvollstaendig: null } })).not.toContain("Unvollständig");
  });
});
