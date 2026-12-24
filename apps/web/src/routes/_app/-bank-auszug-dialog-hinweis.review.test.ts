import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/*
 * Dialog „Auszug bearbeiten“ (#3867): der Satz „Vorschlag aus dem Zeitraum, noch nicht gespeichert.“ in der Statuszeile,
 * je Zustand des Dialogs. Ohne Browser laufen weder der Effekt, der die Umsätze lädt, noch Klicks. Deshalb bekommt der
 * Dialog hier die beiden Zustände, die sonst daraus entstehen, schon beim ersten Rendern: die geladenen Umsätze (der
 * useState gleich nach useServerFn(getAuszugKandidaten)) und was die Person an- oder abgewählt hat (der useState mit der
 * leeren Map). Alles andere am Dialog und die Auswahl darunter sind echt. Erfundene Daten.
 */
const lage = vi.hoisted(() => ({
  kandidatenFn: {},
  kandidaten: [] as unknown[],
  wahl: new Map<string, boolean>(),
  alsNaechstesDerStand: false,
}));

vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  const echt = react.useState;
  const zustand = (anfang: unknown) => {
    if (lage.alsNaechstesDerStand) {
      lage.alsNaechstesDerStand = false;
      return [{ schluessel: "2026-03-01/2026-03-31", kandidaten: lage.kandidaten }, () => {}];
    }
    return anfang instanceof Map ? [lage.wahl, () => {}] : echt(anfang);
  };
  return { ...react, useState: zustand, default: { ...react, useState: zustand } };
});
vi.mock("../../server/functions/bank-auszuege.ts", () => ({ auszugAendernFn: {}, auszugAnlegenFn: {}, getAuszugKandidaten: lage.kandidatenFn }));
vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => {
    lage.alsNaechstesDerStand = fn === lage.kandidatenFn;
    return async () => [];
  },
}));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ invalidate: async () => {} }) }));
vi.mock("../../components/FormDialog.tsx", () => ({
  FormDialog: ({ title, children }: { title: string; children: ReactNode }) => createElement("div", { "data-dialog": title }, children),
}));

const { AuszugDialog } = await import("./-bank-auszug-dialog.tsx");
type Auszug = NonNullable<Parameters<typeof AuszugDialog>[0]["auszug"]>;

const umsatz = (id: string, bookingDate: string, amount: number, imZeitraum: boolean) => ({
  id,
  bookingDate,
  amount,
  counterpartyName: "Testkunde",
  purpose: "",
  dublette: false,
  imZeitraum,
  vorgewaehlt: imZeitraum,
});
const imZeitraum = umsatz("11111111-1111-4111-8111-111111111111", "2026-03-02", 119_000, true);
const danach = umsatz("22222222-2222-4222-8222-222222222222", "2026-04-01", -4_590, false);
type Umsatz = typeof imZeitraum;

const entwurf = (transactionIds: string[]): Auszug => ({
  id: "33333333-3333-4333-8333-333333333333",
  filename: "Kontoauszug_2026_03.pdf",
  periodFrom: "2026-03-01",
  periodTo: "2026-03-31",
  number: "3/2026",
  openingBalance: null,
  closingBalance: null,
  lockedAt: null,
  cancelledAt: null,
  transactionIds,
  sum: 0,
});

/** Die Haken der Umsätze und die Statuszeile; `wahl` ist, was die Person selbst an- oder abgewählt hat */
function dialog(auszug: Auszug, kandidaten: Umsatz[], wahl: [Umsatz, boolean][] = []) {
  lage.kandidaten = kandidaten;
  lage.wahl = new Map(wahl.map(([u, an]) => [u.id, an]));
  const html = renderToStaticMarkup(
    createElement(AuszugDialog, { konto: { id: "44444444-4444-4444-8444-444444444444", name: "Geschäftskonto" }, auszug, auszuege: [], onClose: () => {} }),
  );
  const haken = [...html.matchAll(/<input type="checkbox"( checked="")?/g)].map((m) => (m[1] ? "an" : "aus")).join(",");
  const status = /<div role="status"[^>]*>(.*?)<\/div>/.exec(html)?.[1] ?? "keine Statuszeile";
  return { haken, status: status.replaceAll("\u00a0", " ") };
}

describe("AuszugDialog: Hinweis auf den Vorschlag (#3867)", () => {
  // Gegenprobe: ohne die Zeile mit auszugVorschlagHinweis im Dialog als einziger Test rot
  it("Entwurf ohne Umsätze, einer im Zeitraum vorgewählt: der Satz steht hinter Anzahl und Summe", () => {
    expect(dialog(entwurf([]), [imZeitraum, danach])).toEqual({
      haken: "an,aus",
      status: "1 Umsatz gewählt, Summe 1.190,00 €. Vorschlag aus dem Zeitraum, noch nicht gespeichert.",
    });
  });

  it("kein Hinweis: gespeicherte Umsätze, keine Kandidaten, keiner vorgewählt, alles abgewählt", () => {
    expect(dialog(entwurf([danach.id]), [imZeitraum, danach])).toEqual({ haken: "aus,an", status: "1 Umsatz gewählt, Summe -45,90 €. " });
    expect(dialog(entwurf([]), [])).toEqual({ haken: "", status: "0 Umsätze gewählt, Summe 0,00 €. " });
    expect(dialog(entwurf([]), [danach])).toEqual({ haken: "aus", status: "0 Umsätze gewählt, Summe 0,00 €. " });
    expect(dialog(entwurf([]), [imZeitraum, danach], [[imZeitraum, false]])).toEqual({ haken: "aus,aus", status: "0 Umsätze gewählt, Summe 0,00 €. " });
  });

  // Der Satz nennt die Auswahl einen Vorschlag aus dem Zeitraum. Hat die Person selbst gewählt, und zwar nur einen Umsatz
  // außerhalb des Zeitraums, den Haben nie vorwählt, stimmt beides nicht.
  it("Entwurf ohne Umsätze, nichts war vorgewählt, die Person hakt den Umsatz nach dem Zeitraum an: kein Vorschlag aus dem Zeitraum", () => {
    const stand = dialog(entwurf([]), [danach], [[danach, true]]);
    expect(stand.haken).toBe("an");
    expect(stand.status).not.toContain("Vorschlag aus dem Zeitraum");
  });

  it("Entwurf ohne Umsätze, die Person wählt den Vorschlag ab und den Umsatz nach dem Zeitraum an: kein Vorschlag aus dem Zeitraum", () => {
    const stand = dialog(
      entwurf([]),
      [imZeitraum, danach],
      [
        [imZeitraum, false],
        [danach, true],
      ],
    );
    expect(stand.haken).toBe("aus,an");
    expect(stand.status).not.toContain("Vorschlag aus dem Zeitraum");
  });
});
