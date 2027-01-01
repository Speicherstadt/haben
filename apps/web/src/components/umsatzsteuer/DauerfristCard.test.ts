import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({ Link: () => null, useRouter: () => ({ invalidate: vi.fn() }) }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("../../server/functions/elster-klaerung.ts", () => ({ klaereElsterUebermittlung: vi.fn() }));
vi.mock("../../server/functions/eric.ts", () => ({ getElsterAuftrag: vi.fn() }));
vi.mock("../../server/functions/vat.ts", () => ({ saveVatDauerfrist: vi.fn(), submitVatDauerfrist: vi.fn() }));
import { DauerfristCard } from "./DauerfristCard.tsx";
import { gespeichert } from "./dauerfrist-formular.ts";
import { fristenKurz } from "./FristenAbschnitt.tsx";

type Overview = ComponentProps<typeof DauerfristCard>["overview"];
type Vorschlag = NonNullable<Overview["vorschlag"]>;

const karte = (vorschlag: Vorschlag | null, angaben: Partial<Overview> = {}) =>
  renderToStaticMarkup(
    createElement(DauerfristCard, {
      overview: {
        year: 2026,
        frequency: "monatlich",
        termin: { zeitraum: { year: 2026, month: 1 }, datum: "2026-02-10" },
        active: false,
        beginn: { year: 2026, month: 1 },
        zeitraeume: [{ period: { year: 2026, month: 1 }, fromMonth: null, termin: "2026-02-10" }],
        own: null,
        sent: false,
        vorschlag,
        anbieten: false,
        submissions: [],
        unklar: null,
        ...angaben,
      },
      setup: { certificate: null, herstellerIdConfigured: false, mode: "eric", companyIssues: [] },
    }),
  ).replaceAll("\u00a0", " ");

// #2789, Fall „spät gebucht“: Die Karte sagt, dass der Vorschlag unvollständig ist, und nennt die Zeiträume (Review #3879)
describe("Dauerfristverlängerung: Hinweis zum Vorschlag der Sondervorauszahlung (#2789)", () => {
  const spaetGebucht: Vorschlag = {
    betrag: 174_500,
    vorauszahlungen: 1_600_000,
    angerechnet: 0,
    months: 10,
    periods: 8,
    fehlend: [
      { year: 2025, month: 3 },
      { year: 2025, month: 4 },
    ],
  };

  it("fehlende Voranmeldungen: unvollständig, mit den Zeiträumen und den Monaten der Hochrechnung", () => {
    const html = karte(spaetGebucht);
    expect(html).toContain("Vorschlag 1.745,00 €");
    expect(html).toContain("hochgerechnet von 10 Monaten");
    expect(html).toContain("Unvollständig, ohne gesendete Voranmeldung: März und April 2025.");
  });

  it("keine Voranmeldung des Vorjahres da: kein Betrag als Vorschlag, nur die Zeiträume", () => {
    const fehlend = Array.from({ length: 12 }, (_, i) => ({ year: 2025, month: i + 1 }));
    const html = karte({ ...spaetGebucht, betrag: null, vorauszahlungen: 0, months: 12, periods: 0, fehlend });
    expect(html).toContain("Kein Vorschlag, ohne gesendete Voranmeldung: Januar bis Dezember 2025.");
    expect(html).not.toContain("Vorschlag 0,00 €");
  });

  it("ein Monat, eine Voranmeldung: in der Einzahl", () => {
    const html = karte({ ...spaetGebucht, months: 1, periods: 1, fehlend: [] });
    expect(html).toContain("hochgerechnet von einem Monat (aus einer gesendeten Voranmeldung).");
  });

  it("alle Voranmeldungen da und ganzjährig tätig: weder unvollständig noch hochgerechnet", () => {
    const html = karte({ ...spaetGebucht, months: 12, periods: 12, fehlend: [] });
    expect(html).toContain("aus 12 gesendeten Voranmeldungen");
    expect(html).not.toContain("Unvollständig");
    expect(html).not.toContain("hochgerechnet");
  });
});

// #2788: Ein Antrag gilt ab der Voranmeldung, deren Termin noch aussteht (§ 48 Abs. 1 Satz 1 UStDV)
describe("Dauerfristverlängerung: Beginn im Lauf des Jahres (#2788)", () => {
  const monate = Array.from({ length: 12 }, (_, i) => ({
    period: { year: 2026, month: i + 1 },
    fromMonth: i === 0 ? null : i + 1,
    termin: i === 0 ? "2026-02-10" : i === 5 ? "2026-07-10" : `2026-${String(i + 2).padStart(2, "0")}-10`,
  }));
  const abJuni = {
    zeitraeume: monate,
    beginn: { year: 2026, month: 6 },
    termin: { zeitraum: { year: 2026, month: 6 }, datum: "2026-07-10" },
  } satisfies Partial<Overview>;
  const eintrag = { year: 2026, active: true, sondervorauszahlung: 240_000, fromMonth: 6 };

  /** Was die Auswahl „Gilt ab der Voranmeldung für“ zeigt */
  const auswahl = (html: string) => html.match(/<span class="select-value">([^<]*)</)?.[1];
  /** Steht das Betragsfeld im Formular „Außerhalb von Haben“ statt über dem Antrag? */
  const betragImFormular = (html: string) => html.indexOf("Kz 38") > html.indexOf("Außerhalb von Haben</h3>");

  it("vor dem Antrag: erst ab wann er gilt, dann Kosten und Termin; der Eintrag von Hand beginnt beim ersten Zeitraum", () => {
    const html = karte(null, abJuni);
    const gilt =
      "Beantragst du die Verlängerung heute, gilt sie ab der Voranmeldung für Juni 2026; für die Zeiträume davor ist der Termin vorbei (§ 48 Abs. 1 UStDV). Hast du sie schon länger, trag sie zuerst unter „Außerhalb von Haben“ ein.";
    // Beim ersten Antrag ist die Sondervorauszahlung gleichzeitig zu zahlen (§ 48 Abs. 1 Satz 5 UStDV)
    const kosten = "(§ 47, 48 UStDV). Melde sie mit dem Antrag an und zahle sie gleichzeitig; fällig ist sie spätestens am 10.07.2026.";
    expect(html).toContain(gilt);
    expect(html).toContain(kosten);
    expect(html.indexOf(gilt)).toBeLessThan(html.indexOf(kosten));
    expect(betragImFormular(html)).toBe(false);
    expect(auswahl(html)).toBe("Januar 2026");
    expect(html).toContain("Die Verlängerung gilt dann für alle Voranmeldungen 2026. Termin der Sondervorauszahlung: 10.02.2026.");
  });

  // Antrag im Mai: Er gilt ab dem 2. Quartal (Termin 10.07.), die Sondervorauszahlung richtet sich nach Juli (§ 48 Abs. 1 UStDV)
  it("vierteljährlich, ab Juli monatlich: nennt den Monat zum Termin der Sondervorauszahlung, weil er nicht der Beginn ist", () => {
    const quartale = [41, 42].map((month, i) => ({ period: { year: 2026, month }, fromMonth: i === 0 ? null : 4, termin: "2026-08-10" }));
    const html = karte(null, {
      beginn: { year: 2026, month: 42 },
      termin: { zeitraum: { year: 2026, month: 7 }, datum: "2026-08-10" },
      zeitraeume: [...quartale, ...monate.slice(6)],
    });
    expect(html).toContain("gilt sie ab der Voranmeldung für das 2. Quartal 2026;");
    expect(html).toContain("fällig ist sie spätestens am 10.08.2026, dem Termin der Voranmeldung für Juli 2026 ohne die Verlängerung.");
  });

  it("eingetragen: Stand und Auswahl nennen Juni", () => {
    const html = karte(null, { ...abJuni, active: true, own: eintrag });
    expect(html).toContain(
      "Besteht ab der Voranmeldung für Juni 2026, Sondervorauszahlung 2.400,00 €. Von da an sind Voranmeldungen einen Monat später fällig.",
    );
    expect(html).toContain("(§ 47, 48 UStDV). Melde und zahle sie bis zum 10.07.2026, dem Termin der Voranmeldung für Juni 2026 ohne die Verlängerung.");
    expect(html).not.toContain("Beantragst du die Verlängerung heute");
    expect(auswahl(html)).toBe("Juni 2026");
    expect(html).toContain("Die Voranmeldungen davor bleiben am 10. nach Ablauf des Zeitraums fällig. Termin der Sondervorauszahlung: 10.07.2026.");
  });

  it("vierteljährlich ab dem 3. Quartal: ohne Sondervorauszahlung und ohne Betragsfeld", () => {
    const quartale = [41, 42, 43, 44].map((month, i) => ({ period: { year: 2026, month }, fromMonth: i === 0 ? null : i * 3 + 1, termin: null }));
    const html = karte(null, {
      frequency: "vierteljaehrlich",
      termin: null,
      active: true,
      beginn: { year: 2026, month: 43 },
      zeitraeume: quartale,
      own: { ...eintrag, sondervorauszahlung: null, fromMonth: 7 },
    });
    expect(html).toContain("Besteht ab der Voranmeldung für das 3. Quartal 2026.");
    expect(html).toContain("Ohne Sondervorauszahlung.");
    expect(html).not.toContain("Kz 38");
  });

  // Antrag im August: Er geht ohne Sondervorauszahlung, ein Eintrag ab Januar braucht ihren Betrag
  it("monatlich, ab Juli vierteljährlich: Der Betrag steht beim Eintrag von Hand, nicht über dem Antrag", () => {
    const zeitraeume = [...monate.slice(0, 6), ...[43, 44].map((month, i) => ({ period: { year: 2026, month }, fromMonth: 7 + i * 3, termin: null }))];
    const html = karte(null, { frequency: "vierteljaehrlich", termin: null, beginn: { year: 2026, month: 43 }, zeitraeume });
    expect(html).toContain("Bei vierteljährlicher Abgabe beantragst du die Verlängerung einmal, ohne Sondervorauszahlung");
    expect(html.split("Kz 38")).toHaveLength(2);
    expect(betragImFormular(html)).toBe(true);
  });

  it("nach dem letzten Termin des Jahres: zuerst die Absage, Betrag ohne Vorschlag beim Eintrag von Hand", () => {
    const vorschlag: Vorschlag = { betrag: 174_500, vorauszahlungen: 1_919_500, angerechnet: 0, months: 12, periods: 12, fehlend: [] };
    const html = karte(vorschlag, { zeitraeume: monate, beginn: null });
    expect(html).toContain(
      "Für 2026 kannst du die Verlängerung nicht mehr beantragen: Auch der Termin der letzten Voranmeldung des Jahres ist vorbei (§ 48 Abs. 1 UStDV). Hattest du sie schon, trag sie unter „Außerhalb von Haben“ ein.",
    );
    expect(html).not.toContain("Einen Monat mehr Zeit");
    expect(html).not.toContain("Über ERiC senden");
    expect(html).toContain("Stand speichern");
    // Gefragt ist der angemeldete Betrag, nicht der Vorschlag; ein still gespeichertes 0,00 fehlte in Kz 39
    expect(betragImFormular(html)).toBe(true);
    expect(html).toContain("Der Betrag, den du beim Finanzamt angemeldet hast.");
    expect(html).not.toContain("1.745,00");
    expect(html).not.toContain('value="0,00"');
  });

  it("unklare Übermittlung: kein Verweis auf „Außerhalb von Haben“, der Bereich fehlt bis zur Klärung", () => {
    const unklar: Overview["unklar"] = {
      id: "1",
      titel: "Dauerfristverlängerung 2026",
      am: new Date("2026-07-02T10:00:00Z"),
      grund: "neustart",
      transferTicket: null,
      nurNachtragen: false,
    };
    for (const angaben of [abJuni, { zeitraeume: monate, beginn: null }]) expect(karte(null, { ...angaben, unklar })).not.toContain("Außerhalb von Haben");
  });
});

describe("Dauerfristverlängerung: Meldung nach dem Speichern (#2788)", () => {
  it("nennt den gewählten Beginn, beim ersten Zeitraum nur das Jahr", () => {
    expect(gespeichert(2026, { active: true, fromMonth: 6 }, { year: 2026, month: 6 })).toBe(
      "Dauerfristverlängerung ab der Voranmeldung für Juni 2026 eingetragen.",
    );
    expect(gespeichert(2026, { active: true, fromMonth: 7 }, { year: 2026, month: 43 })).toBe(
      "Dauerfristverlängerung ab der Voranmeldung für das 3. Quartal 2026 eingetragen.",
    );
    expect(gespeichert(2026, { active: true, fromMonth: null }, { year: 2026, month: 1 })).toBe("Dauerfristverlängerung für 2026 eingetragen.");
    expect(gespeichert(2026, { active: false, fromMonth: null }, undefined)).toBe("Dauerfristverlängerung ab 2026 beendet.");
  });
});

describe("Überschrift des zugeklappten Bereichs (#2788)", () => {
  it("nennt den Beginn im Lauf des Jahres", () => {
    const frequency = { year: 2026, own: [], frequency: "monatlich" } as unknown as Parameters<typeof fristenKurz>[0];
    const dauerfrist = { frequency: "monatlich", active: true, beginn: { year: 2026, month: 6 }, own: { sondervorauszahlung: 240_000, fromMonth: 6 } };
    expect(fristenKurz(frequency, dauerfrist as unknown as Overview).replaceAll("\u00a0", " ")).toContain(
      "Dauerfristverlängerung besteht ab Juni 2026, Sondervorauszahlung 2.400,00 €",
    );
  });
});
