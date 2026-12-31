import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/* Angaben einer Abschlagsrechnung (#3861): Ist sie ganz zurückgenommen, gibt es nichts abzurechnen */

const leer = vi.hoisted(() => () => null);
vi.mock("@tanstack/react-router", () => ({
  useNavigate: leer,
  Link: ({ children, to }: { children: string; to: string }) => createElement("a", { href: to }, children),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: leer }));
vi.mock("../../../server/functions/quotes.ts", () => ({ invoiceFromQuote: leer }));
vi.mock("../../../lib/use-bereich.ts", () => ({ useBereichAktiv: () => true }));
vi.mock("../../../components/ArchiveStatus.tsx", () => ({ LockedAndArchived: leer }));
vi.mock("../../../components/Ledger.tsx", () => ({ BuchungLinks: leer }));

const { RechnungAngaben } = await import("./-rechnung-angaben.tsx");

function angaben(abziehbar: boolean, lines: object[] = [], fromQuote: object | null = null, felder: object = {}) {
  const invoice = {
    id: "a1",
    kind: "rechnung",
    variant: "abschlag",
    buyer: { name: "Muster GmbH" },
    issueDate: "2026-09-01",
    dueDate: "2026-09-15",
    net: 100_000,
    tax: 19_000,
    gross: 119_000,
    currency: "EUR",
    priceMode: "netto",
    format: "zugferd",
    taxTreatment: "regulaer",
    ...felder,
  };
  const data = { invoice, lines, corrects: null, correctedBy: [], buchungen: [], deducts: [], deductedIn: [], abziehbar, fromQuote };
  return renderToStaticMarkup(createElement(RechnungAngaben, { data, cancelled: undefined, action: {} } as unknown as Parameters<typeof RechnungAngaben>[0]));
}

describe("Schlussrechnung an der Abschlagsrechnung", () => {
  it("lässt sich erstellen, solange etwas abzuziehen bleibt", () => {
    expect(angaben(true)).toContain("Schlussrechnung erstellen");
  });
  it("führt mit Angebot über das Angebot, nicht zum leeren Entwurf (#4495)", () => {
    const html = angaben(true, [], { id: "q1", number: "AN-1" });
    expect(html).toContain('<button type="button" class="link-button">Schlussrechnung erstellen</button>');
    expect(html).not.toContain('href="/rechnungen/neu"');
  });
  it("öffnet ohne Angebot den Entwurf mit den offenen Abschlägen", () => {
    expect(angaben(true)).toContain('<a href="/rechnungen/neu">Schlussrechnung erstellen</a>');
  });
  it("wird nach voller Rücknahme nicht mehr angeboten", () => {
    expect(angaben(false)).not.toContain("Schlussrechnung erstellen");
  });
});

/** Angaben als Text mit einfachen Leerzeichen */
const text = (lines: object[], felder?: object) =>
  angaben(true, lines, null, felder)
    .replace(/<[^>]+>/g, " ")
    .replace(/[\s\u00a0\u202f]+/g, " ");

describe("Kaution in den Angaben (#1664)", () => {
  it("steht als eigener Betrag zwischen Umsatzsteuer und Brutto", () => {
    expect(text([{ net: 100_000 }, { net: 20_000, kaution: true }])).toMatch(/Umsatzsteuer\s+190,00 €\s+Kaution \(ohne Umsatzsteuer\)\s+200,00 €\s+Brutto/);
  });
  it("fehlt ohne Kaution", () => {
    expect(text([{ net: 100_000, kaution: null }])).not.toContain("Kaution");
  });
});

describe("Summen ohne Umsatzsteuer (#4498)", () => {
  const ohne = { taxTreatment: "reverse_charge", net: 100_000, tax: 0, gross: 100_000 };
  it("zeigt nur den Gesamtbetrag", () => {
    const html = text([{ net: 100_000 }], ohne);
    // „Umsatzsteuer“ nennt nur noch die Behandlung, keinen Betrag
    expect(html).toContain("Fällig 15.09.2026 Gesamtbetrag 1.000,00 € Format");
    expect(html).not.toMatch(/netto|brutto/i);
  });
  it("zeigt mit Kaution dieselben Zeilen wie das Blatt", () => {
    expect(text([{ net: 100_000 }, { net: 20_000, kaution: true }], { ...ohne, gross: 120_000 })).toContain(
      "Summe ohne Kaution 1.000,00 € Kaution (ohne Umsatzsteuer) 200,00 € Gesamtbetrag 1.200,00 €",
    );
  });
  it("zeigt beim Nullsteuersatz weiter Netto, Umsatzsteuer und Brutto: Er ist ausgewiesen", () => {
    expect(text([{ net: 100_000 }], { ...ohne, taxTreatment: "regulaer" })).toContain("Netto 1.000,00 € Umsatzsteuer 0,00 € Brutto 1.000,00 €");
  });
});
