import { formatEuro } from "@haben/core";
import { createElement, Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AbschlussAfaStand } from "../../lib/offene-afa.ts";

const { dialoge, close } = vi.hoisted(() => ({
  dialoge: [] as { title: string; confirmLabel: string; facts?: unknown; onConfirm: () => void; children: ReactNode }[],
  close: vi.fn(async () => ({})),
}));
vi.mock("../../server/functions/abschluss.ts", () => ({ closeYearFn: close }));
vi.mock("../../server/functions/assets.ts", () => ({ bookDepreciationFn: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => createElement("a", { href: to }, children),
  useRouter: () => ({ invalidate: async () => {} }),
}));
// Der echte Dialog steht erst im Browser im Dokument; hier zählt, was die Seite ihm gibt
vi.mock("../ConfirmDialog.tsx", () => ({
  ConfirmDialog: (props: (typeof dialoge)[number]) => {
    dialoge.push(props);
    return createElement(Fragment);
  },
}));
import { sperrendePunkte } from "../../lib/jahresabschluss.ts";
import { JahrAbschliessen } from "./JahrAbschliessen.tsx";
import { OffenePunkte } from "./OffenePunkte.tsx";

/*
 * Fehlende AfA mit dem Jahresabschluss buchen (#3545): Der Abschluss ist frei, wenn nur sie fehlt und er sie mitbuchen kann.
 * Die Rückfrage nennt Zahl und Summe, und nur das wird bestätigt. Sonst steht der Knopf „AfA … buchen“ bei den offenen Punkten.
 */

const AFA = { tone: "fehler" as const, text: "AfA 2025 fehlt für 2 Anlagen.", afa: true as const };
const BELEG = { tone: "fehler" as const, text: "Ein Beleg mit Datum in 2025 ist noch nicht gebucht." };
const LAUFEND = { tone: "fehler" as const, text: "Das Jahr 2025 ist noch nicht vorbei.", laufend: true as const };
const stand = (teil: Partial<AbschlussAfaStand> = {}): AbschlussAfaStand => ({
  jahr: 2025,
  anlagen: 2,
  summe: 720_000,
  fahrzeuge: [],
  buchbar: true,
  mitAbschluss: true,
  ...teil,
});

const text = (node: ReactNode) => renderToStaticMarkup(createElement(Fragment, null, node));
beforeEach(() => {
  dialoge.length = 0;
  close.mockClear();
});

describe("sperrendePunkte", () => {
  it("lässt fehlende AfA nur weg, wenn der Abschluss sie mitbucht", () => {
    expect(sperrendePunkte({ issues: [AFA], afaBuchen: stand() })).toEqual([]);
    expect(sperrendePunkte({ issues: [AFA, BELEG], afaBuchen: stand() })).toEqual([BELEG]);
    expect(sperrendePunkte({ issues: [AFA], afaBuchen: stand({ mitAbschluss: false }) })).toEqual([AFA]);
    expect(sperrendePunkte({ issues: [{ tone: "hinweis" }], afaBuchen: null })).toEqual([]);
  });
});

describe("JahrAbschliessen", () => {
  const seite = (issues: (typeof AFA | typeof BELEG)[], afaBuchen: AbschlussAfaStand | null, kapitalgesellschaft = true) =>
    renderToStaticMarkup(createElement(JahrAbschliessen, { data: { year: 2025, status: null, issues, afaBuchen, kapitalgesellschaft }, jahrName: "2025" }));

  it("nennt in der Rückfrage Zahl und Summe der AfA und schickt genau das Bestätigte", async () => {
    const html = seite([AFA], stand());
    expect(html).toContain('<button type="button" class="btn btn-primary">2025 abschließen</button>');
    expect(html).toContain("Haben bucht dabei auch die fehlende AfA 2025");
    const [dialog] = dialoge;
    expect(dialog).toMatchObject({
      title: "Jahr 2025 endgültig abschließen?",
      confirmLabel: "AfA buchen und 2025 abschließen",
      danger: true,
      facts: [
        { label: "Anlagen", value: "2" },
        { label: "AfA 2025", value: formatEuro(720_000), strong: true },
      ],
    });
    const folgen = text(dialog!.children);
    expect(folgen).toContain("nimmt das Jahr keine Buchung mehr an");
    expect(folgen).toContain("Die Abschreibungen für 2025 werden für 2 Anlagen gebucht und festgeschrieben");
    // Privatnutzung gibt es in der GmbH nicht
    expect(folgen).toContain("Abgänge, Sonder-AfA und IAB-Herabsetzung prüfst du vorher");
    expect(folgen).toContain("Bilanz und GuV auf dieser Seite enthalten das noch nicht.");
    expect(folgen).toContain('<a href="/anlagen">unter Anlagen</a>');
    dialog!.onConfirm();
    await vi.waitFor(() => expect(close).toHaveBeenCalledWith({ data: { year: 2025, afa: { anlagen: 2, summe: 720_000, fahrzeuge: 0 } } }));
  });

  it("nennt im Einzelunternehmen auch die Privatnutzung gemieteter Fahrzeuge", () => {
    seite([AFA], stand({ anlagen: 0, summe: 0, fahrzeuge: ["Leasingwagen"] }), false);
    expect(dialoge[0]).toMatchObject({ confirmLabel: "Privatnutzung buchen und 2025 abschließen", facts: [] });
    expect(text(dialoge[0]!.children)).toContain("Die Privatnutzung 2025 von „Leasingwagen“ wird je Monat gebucht");
  });

  it("bleibt ohne fehlende AfA wie bisher und schickt keine AfA", async () => {
    expect(seite([], null)).not.toContain("AfA");
    expect(dialoge[0]!.confirmLabel).toBe("2025 abschließen");
    expect(text(dialoge[0]!.children)).not.toContain("AfA");
    dialoge[0]!.onConfirm();
    await vi.waitFor(() => expect(close).toHaveBeenCalledWith({ data: { year: 2025 } }));
  });

  it("sperrt den Knopf bei anderen Fehlern und wenn Steuern am Ergebnis hängen", () => {
    const gesperrt = '<button type="button" class="btn btn-primary" disabled="">2025 abschließen</button>';
    expect(seite([AFA, BELEG], stand())).toContain(gesperrt);
    const mitSteuern = seite([AFA], stand({ mitAbschluss: false }));
    expect(mitSteuern).toContain(gesperrt);
    expect(mitSteuern).not.toContain("Haben bucht dabei");
  });
});

describe("OffenePunkte", () => {
  const karte = (issues: (typeof AFA | typeof LAUFEND)[], afaBuchen: AbschlussAfaStand | null) =>
    renderToStaticMarkup(createElement(OffenePunkte, { data: { year: 2025, issues, afaBuchen, kapitalgesellschaft: true } }));

  it("bietet den Knopf an und sagt, dass auch der Abschluss die AfA bucht", () => {
    const html = karte([AFA], stand());
    expect(html).toContain("AfA 2025 buchen</button>");
    expect(html).toContain("Buche die AfA hier oder zusammen mit dem Abschluss.");
    expect(html).not.toContain("Vor dem Abschluss: AfA");
    expect(dialoge[0]).toMatchObject({ title: "AfA 2025 buchen?", confirmLabel: "AfA buchen" });
  });

  it("nennt die Reihenfolge, wenn Steuern am Ergebnis hängen", () => {
    const html = karte([AFA], stand({ mitAbschluss: false }));
    expect(html).toContain("Vor dem Abschluss: AfA 2025 fehlt für 2 Anlagen.");
    expect(html).toContain("AfA 2025 buchen</button>");
    expect(html).toContain("Buche die AfA zuerst und prüfe danach die Steuerrückstellungen");
  });

  it("erklärt im laufenden Jahr keine Reihenfolge", () => {
    const html = karte([LAUFEND, AFA], stand({ mitAbschluss: false }));
    expect(html).toContain("AfA 2025 buchen</button>");
    expect(html).not.toContain("Steuerrückstellungen");
  });

  it("verweist auf die Anlagen, wenn sich das Jahr nicht buchen lässt", () => {
    const html = karte([AFA], stand({ buchbar: false, mitAbschluss: false }));
    expect(html).not.toContain("<button");
    expect(html).toContain('<a href="/anlagen">Zu den Anlagen</a>');
  });

  it("zeigt ohne offene Punkte keine Karte", () => {
    expect(karte([], null)).toBe("");
  });
});
