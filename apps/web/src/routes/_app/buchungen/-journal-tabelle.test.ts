import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, params, search, ...rest }: { children: ReactNode; to: string; params?: Record<string, string>; search?: Record<string, unknown> }) => {
    const pfad = Object.entries(params ?? {}).reduce((p, [name, wert]) => p.replace(`$${name}`, wert), to);
    const suche = new URLSearchParams(Object.entries(search ?? {}).map(([k, v]) => [k, String(v)])).toString();
    return createElement("a", { href: suche ? `${pfad}?${suche}` : pfad, ...rest }, children);
  },
  useLocation: () => "",
  useRouter: () => ({}),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("../../../server/functions/journal.ts", () => ({ reverseManualEntryFn: () => undefined }));
import { JournalTabelle } from "./-journal-tabelle.tsx";

const buchung = (sourceType: string) =>
  ({
    id: "e1",
    date: "2025-12-31",
    description: "Arbeitszimmer 2025: Jahrespauschale, 12 Monate",
    sourceType,
    sourceId: "p1",
    invoiceId: null,
    documentId: null,
    transactionId: null,
    voucherId: null,
    reversal: false,
    reversed: false,
    betrag: 126_000,
    lines: [
      { id: "l1", account: "4288", name: "Häusliches Arbeitszimmer", debit: 126_000, credit: 0, taxCode: null, kost1: null, kost2: null },
      { id: "l2", account: "1890", name: "Privateinlagen", debit: 0, credit: 126_000, taxCode: null, kost1: null, kost2: null },
    ],
  }) as never;

const zeichne = (sourceType: string) =>
  renderToStaticMarkup(
    createElement(JournalTabelle, {
      entries: [buchung(sourceType)],
      period: { year: 2025, month: 12 } as never,
      rolle: "inhaber",
      aktion: { busy: false, run: async () => {} } as never,
      zuruecksetzen: () => {},
    }),
  );

describe("Journal: Herkunft einer Pauschale", () => {
  // Die Jahrespauschale hat seit #2391 eine eigene Herkunft; sie führt wie jede Pauschale auf die Seite Pauschalen,
  // nicht in den Bankabgleich, in dem es zu ihr nichts gibt (Privateinlage ohne Zahlung).
  it.each(["pauschale", "pauschaleArbeitszimmer"])("%s verweist auf /pauschalen des Jahres", (sourceType) => {
    const html = zeichne(sourceType);
    expect(html).toMatch(/<a href="\/pauschalen\?jahr=2025" class="journal-source">/);
    expect(html).not.toContain('href="/bank"');
  });
});
