import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DauerfristHinweis, dauerfristHinweisText } from "./DauerfristHinweis.tsx";
import type { Overview } from "./dauerfrist-formular.ts";

const bereich = vi.hoisted(() => ({ aktiv: true }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  useRouter: () => ({ invalidate: vi.fn() }),
}));
vi.mock("@tanstack/react-start", async (original) => ({
  ...(await original<typeof import("@tanstack/react-start")>()),
  useServerFn: (fn: unknown) => fn,
}));
vi.mock("../../lib/use-bereich.ts", () => ({ useBereichAktiv: (id: string) => id !== "elsterhinweise" || bereich.aktiv }));
vi.mock("../../server/functions/dauerfrist.ts", () => ({ dismissDauerfristHinweis: vi.fn() }));

const januar = { year: 2027, month: 1 };
/** Was der Hinweis von den Zeiträumen des Jahres braucht: den ersten */
const zeitraeume = (year: number, month: number) => [{ period: { year, month } }] as unknown as Overview["zeitraeume"];
const monatlich = {
  year: 2027,
  frequency: "monatlich",
  termin: { zeitraum: januar, datum: "2027-02-10" },
  active: false,
  beginn: januar,
  zeitraeume: zeitraeume(2027, 1),
  own: null,
  sent: false,
  vorschlag: { betrag: 400_000, vorauszahlungen: 4_400_000, angerechnet: 0, months: 12, periods: 12, fehlend: [] },
  anbieten: true,
  submissions: [],
  unklar: null,
} satisfies Overview;
const quartal = {
  ...monatlich,
  frequency: "vierteljaehrlich",
  termin: null,
  beginn: { year: 2027, month: 41 },
  zeitraeume: zeitraeume(2027, 41),
} satisfies Overview;

const text = (overview: Overview) => dauerfristHinweisText(overview).replaceAll("\u00a0", " ");

describe("Hinweis auf die Dauerfristverlängerung: was sie bringt und kostet (#4345)", () => {
  it("vierteljährlich: ohne Sondervorauszahlung", () => {
    expect(text(quartal)).toBe("Du kannst jede Voranmeldung einen Monat später abgeben und zahlen, ohne Sondervorauszahlung.");
  });

  it("monatlich: Betrag, Termin und Abzug der Sondervorauszahlung", () => {
    expect(text(monatlich)).toBe(
      "Du kannst jede Voranmeldung einen Monat später abgeben und zahlen. Dafür zahlst du einmal im Jahr eine Sondervorauszahlung, für 2027 sind es 4.000,00 €. Fällig ist sie mit dem Antrag, spätestens am 10.02.2027. In der letzten Voranmeldung des Jahres wird sie abgezogen.",
    );
  });

  it("monatlich nach einem Vorjahr mit Überschuss: nichts zu zahlen, nur der Antrag bis zum Termin", () => {
    expect(text({ ...monatlich, vorschlag: { ...monatlich.vorschlag, betrag: 0 } })).toBe(
      "Du kannst jede Voranmeldung einen Monat später abgeben und zahlen. Eine Sondervorauszahlung fällt für 2027 nicht an. Den Antrag sendest du spätestens am 10.02.2027.",
    );
  });

  // Vierteljährlich, ab April monatlich: Der 10. Mai gilt für April, der Antrag fürs 1. Quartal müsste früher da sein (§ 48 Abs. 1 Satz 1 UStDV)
  it("nennt keinen Termin für den Antrag, wenn die Verlängerung schon vor der ersten monatlichen Voranmeldung beginnt", () => {
    const wechsel = {
      ...monatlich,
      beginn: quartal.beginn,
      zeitraeume: quartal.zeitraeume,
      termin: { zeitraum: { year: 2027, month: 4 }, datum: "2027-05-10" },
    };
    expect(text({ ...wechsel, vorschlag: { ...monatlich.vorschlag, betrag: 0 } })).toBe(
      "Du kannst jede Voranmeldung einen Monat später abgeben und zahlen. Eine Sondervorauszahlung fällt für 2027 nicht an.",
    );
    expect(text(wechsel)).toContain("für 2027 sind es 4.000,00 €. Fällig ist sie mit dem Antrag. In der letzten Voranmeldung");
    // Ist das Quartal vorbei, beginnt sie mit April, und der Termin stimmt wieder
    expect(text({ ...wechsel, beginn: { year: 2027, month: 4 } })).toContain("Fällig ist sie mit dem Antrag, spätestens am 10.05.2027.");
  });

  // Antrag am 5. Januar 2027 für 2026: Für November und früher bleibt der alte Termin (§ 48 Abs. 1 Satz 1 UStDV)
  it.each([
    ["monatlich", { ...monatlich, year: 2026, beginn: { year: 2026, month: 12 }, zeitraeume: zeitraeume(2026, 1) }, "Dezember 2026"],
    ["vierteljährlich", { ...quartal, year: 2026, beginn: { year: 2026, month: 44 }, zeitraeume: zeitraeume(2026, 41) }, "das 4. Quartal 2026"],
  ])("im Lauf des Jahres, %s: nennt den ersten Zeitraum mit Verlängerung", (_, overview, ab) => {
    expect(text(overview)).toMatch(
      new RegExp(`^Beantragst du sie jetzt, kannst du ab der Voranmeldung für ${ab} jede einen Monat später abgeben und zahlen[.,]`),
    );
  });

  // Ein Betrag aus einem Teil der Voranmeldungen wäre zu niedrig
  it.each([
    ["keine Voranmeldung des Vorjahres da", { betrag: null, fehlend: [{ year: 2026, month: 12 }] }],
    ["eine Voranmeldung des Vorjahres fehlt", { betrag: 390_000, fehlend: [{ year: 2026, month: 12 }] }],
  ])("monatlich, %s: die Regel statt eines Betrags", (_, teil) => {
    const satz = text({ ...monatlich, vorschlag: { ...monatlich.vorschlag, ...teil } });
    expect(satz).toContain("eine Sondervorauszahlung: ein Elftel der Vorauszahlungen des Vorjahres. Fällig ist sie");
    expect(satz).not.toContain("€");
  });

  it("monatlich ohne Vorjahr: die erwarteten Vorauszahlungen (§ 47 Abs. 3 UStDV)", () => {
    expect(text({ ...monatlich, vorschlag: null })).toContain("ein Elftel der Vorauszahlungen, die du für 2027 erwartest. Fällig ist sie");
  });
});

describe("Hinweis auf die Dauerfristverlängerung: wann er dasteht (#4345)", () => {
  beforeEach(() => {
    bereich.aktiv = true;
  });
  const html = (overview: Overview, kleinunternehmer = false) =>
    renderToStaticMarkup(createElement(DauerfristHinweis, { overview, kleinunternehmer, onAntrag: () => {} }));

  it("mit dem Weg zum Antrag, zum Eintragen einer bestehenden und „Nicht mehr vorschlagen“", () => {
    expect(html(quartal)).toContain("Hast du sie schon, trag sie unter „Fristen und Zeitraum ändern“ ein.");
    expect(html(quartal)).toMatch(/<button[^>]*>Zum Antrag<\/button><button[^>]*>Nicht mehr vorschlagen<\/button>/);
  });

  it.each([
    ["wenn der Server ihn nicht anbietet", { anbieten: false }, false],
    ["bei Befreiung", { frequency: "keine" }, false],
    ["solange unklar ist, ob der Antrag angekommen ist", { unklar: {} }, false],
    ["für Kleinunternehmer", {}, true],
  ] as const)("nicht %s", (_, teil, kleinunternehmer) => {
    expect(html({ ...quartal, ...teil } as Overview, kleinunternehmer)).toBe("");
  });

  it("nicht, wenn die Steuerberatung die Meldungen abgibt", () => {
    bereich.aktiv = false;
    expect(html(monatlich)).toBe("");
  });
});
