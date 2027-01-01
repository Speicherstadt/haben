import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/*
 * Dialog „Auszug bearbeiten“ (#2546, #3867): welche Umsätze angehakt sind, bevor die Person etwas wählt. Der FormDialog
 * hängt sich nur im Browser an den body und die Umsätze lädt ein Effekt; hier steht statt der Auswahl, was der Dialog ihr
 * für zwei Umsätze als gewählt meldet. Hochladen, Wählen und Speichern im Browser prüft e2e/bank-kontoauszug-schritte.ts.
 */
const umsaetze = vi.hoisted(() => [
  { id: "11111111-1111-4111-8111-111111111111", vorgewaehlt: true },
  { id: "22222222-2222-4222-8222-222222222222", vorgewaehlt: false },
]);
vi.mock("../../server/functions/bank-auszuege.ts", () => ({ auszugAendernFn: {}, auszugAnlegenFn: {}, getAuszugKandidaten: {} }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: () => async () => [] }));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: async () => {} }) }));
vi.mock("../../components/FormDialog.tsx", () => ({
  FormDialog: ({ title, children }: { title: string; children: ReactNode }) => createElement("div", { "data-dialog": title }, children),
}));
vi.mock("./-bank-auszug-auswahl.tsx", () => ({
  UmsatzAuswahl: ({ gewaehlt }: { gewaehlt: (k: { id: string; vorgewaehlt: boolean }) => boolean }) =>
    createElement("output", { "data-gewaehlt": umsaetze.map((k) => (gewaehlt(k) ? "an" : "aus")).join(",") }),
}));

const { AuszugDialog } = await import("./-bank-auszug-dialog.tsx");
type Auszug = NonNullable<Parameters<typeof AuszugDialog>[0]["auszug"]>;

const entwurf = (transactionIds: string[]): Auszug => ({
  id: "33333333-3333-4333-8333-333333333333",
  filename: "Kontoauszug_2026_03.pdf",
  periodFrom: "2026-03-01",
  periodTo: "2026-03-31",
  number: "3/2026",
  openingBalance: 100_000,
  closingBalance: 214_410,
  lockedAt: null,
  cancelledAt: null,
  transactionIds,
  sum: 0,
});

function gewaehlt(auszug: Auszug | null): string {
  const html = renderToStaticMarkup(
    createElement(AuszugDialog, { konto: { id: "44444444-4444-4444-8444-444444444444", name: "Geschäftskonto" }, auszug, auszuege: [], onClose: () => {} }),
  );
  return /data-gewaehlt="([^"]*)"/.exec(html)?.[1] ?? "keine Auswahl im Markup";
}

describe("AuszugDialog: Vorauswahl der Umsätze (#3867)", () => {
  it("Entwurf ohne Umsätze, wie ihn die REST-API anlegt: die Umsätze im Zeitraum sind angehakt, der daneben nicht", () => {
    expect(gewaehlt(entwurf([]))).toBe("an,aus");
  });

  it("Entwurf mit gespeicherten Umsätzen: es gilt der gespeicherte Stand, nicht die Vorauswahl", () => {
    expect(gewaehlt(entwurf([umsaetze[1]!.id]))).toBe("aus,an");
  });

  it("neuer Auszug: die Vorauswahl aus dem Zeitraum", () => {
    expect(gewaehlt(null)).toBe("an,aus");
  });
});
