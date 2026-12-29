import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Oeffnen } from "./Belegansicht.tsx";
import { BelegVorschau } from "./BelegVorschau.tsx";

// Die Seiten lädt erst der Browser
vi.mock("../server/functions/belegseiten.ts", () => ({ getBelegSeiten: vi.fn(), getBelegSeitentext: vi.fn() }));
vi.mock("../server/functions/e-rechnung.ts", () => ({ getBelegERechnung: vi.fn() }));
// Die Antwort des Servers zur E-Rechnung; ohne Effekt liefe im statischen Markup keine Abfrage
const antwort = vi.hoisted(() => ({ daten: { art: "keine" } as unknown, fehler: false }));
vi.mock("./DokumentVorschau.tsx", () => ({ useVorschauDaten: () => ({ daten: antwort.daten, fehler: antwort.fehler }) }));
// „Öffnen“ kommt erst im Browser in die Leiste (`createToolbar`); hier steht es mit derselben Adresse hinter der Ansicht
vi.mock("./Belegansicht.tsx", async (original) => {
  const echt = await original<typeof import("./Belegansicht.tsx")>();
  const { createElement: element, Fragment } = await import("react");
  return {
    ...echt,
    Belegansicht: (props: Parameters<typeof echt.Belegansicht>[0]) =>
      element(Fragment, null, element(echt.Belegansicht, props), element(echt.Oeffnen, { oeffnen: props.oeffnen, eng: false })),
  };
});

const html = (mimeType: string, filename = "beleg.pdf", extractedBy?: string | null, eRechnung?: boolean | null) =>
  renderToStaticMarkup(
    createElement(BelegVorschau, {
      beleg: { id: "b1", mimeType, filename, ...(extractedBy === undefined ? {} : { extractedBy }), ...(eRechnung === undefined ? {} : { eRechnung }) },
    }),
  );

describe("Vorschau eines Belegs, auf der Belegseite und auf der Bankseite (#2187)", () => {
  it("PDF in der Belegansicht mit dem Viewer aus @speicherstadt/pdf, ohne Rahmen des Browsers; „Öffnen“ führt zum Original (#2155)", () => {
    const pdf = html("application/pdf");
    expect(pdf).toContain('<div class="beleg-ansicht">');
    expect(pdf).not.toContain("<iframe");
    expect(pdf).toMatch(
      /<a class="btn btn-sm btn-ghost" href="\/api\/beleg\/b1" target="_blank" rel="noopener noreferrer">.*Öffnen<span class="visually-hidden"> \(öffnet in neuem Tab\)<\/span><\/a>/,
    );
    // Den Viewer baut erst der Browser; bis dahin lädt nichts die Datei
    expect(pdf).toContain('<div class="beleg-ansicht-flaeche"></div>');
    expect(pdf).not.toContain("<img");
  });

  it("Bild in derselben Ansicht", () => {
    const bild = html("image/jpeg", "quittung.jpg");
    expect(bild).toContain('<div class="beleg-ansicht">');
    expect(bild).toContain('href="/api/beleg/b1"');
  });

  it("Eng nur das Symbol von „Öffnen“, mit seinem Namen", () => {
    const eng = renderToStaticMarkup(createElement(Oeffnen, { oeffnen: "/api/beleg/b1", eng: true }));
    expect(eng).toMatch(
      /<a class="btn btn-sm btn-ghost btn-icon" href="\/api\/beleg\/b1" title="Öffnen" aria-label="Öffnen \(öffnet in neuem Tab\)" target="_blank" rel="noopener noreferrer">/,
    );
    expect(eng).not.toContain("Öffnen</a>");
  });

  it("XML ohne E-Rechnung und HEIC: keine Vorschau, aber die Datei zum Öffnen", () => {
    expect(html("application/xml", "rechnung.xml")).toContain("Für dieses XML gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toContain("Für dieses Format gibt es keine Vorschau.");
    expect(html("image/heic", "foto.heic")).toMatch(
      /<a href="\/api\/beleg\/b1" target="_blank" rel="noopener noreferrer">Datei öffnen<span class="visually-hidden"> \(öffnet in neuem Tab\)<\/span><\/a>/,
    );
  });
});

describe("E-Rechnung in der Vorschau (#3902)", () => {
  const ansicht = (keineERechnung: boolean) => ({
    art: "ansicht",
    ansicht: {
      alles: { titel: "Rechnung", zeilen: [{ name: "Rechnungsnummer", wert: "RE-1", bt: "BT-1" }], abschnitte: [] },
      anhaenge: [{ name: "nachweis.pdf", groesse: 5, adresse: "https://example.com/a" }],
      prozess: [],
      keineERechnung,
      gekuerzt: false,
    },
  });
  const mit = (daten: unknown, mimeType: string) => {
    antwort.daten = daten;
    try {
      return html(mimeType);
    } finally {
      antwort.daten = { art: "keine" };
    }
  };

  it("ZUGFeRD zeigt zuerst die E-Rechnung und lässt auf das PDF umschalten", () => {
    const seite = mit(ansicht(false), "application/pdf");
    expect(seite).toContain('aria-pressed="true">E-Rechnung</button>');
    expect(seite).toContain('<dt title="BT-1">Rechnungsnummer</dt><dd translate="no">RE-1</dd>');
    expect(seite).not.toContain("beleg-ansicht");
  });

  it("Reines XML nur als Darstellung; Anhänge als Download, Adressen nie als Verweis", () => {
    const seite = mit(ansicht(false), "application/xml");
    expect(seite).not.toContain("segmented");
    expect(seite).toContain('<a href="/api/beleganhang/b1/0" download="">nachweis.pdf</a>');
    expect(seite).not.toContain('href="https://example.com/a"');
  });

  it("Lange und mehrzeilige Werte stehen in voller Breite unter ihrem Namen", () => {
    const daten = ansicht(false);
    daten.ansicht.alles.zeilen.push(
      { name: "Zahlungsbedingungen", wert: "Zahlbar ohne Abzug bis zum 16.10.2026 (14 Tage).", bt: "BT-20" },
      { name: "Hinweis", wert: "Zeile eins\nZeile zwei", bt: "BT-22" },
    );
    const seite = mit(daten, "application/xml");
    expect(seite.match(/class="e-rechnung-lang"/g)).toHaveLength(2);
    expect(seite).toContain('<div><dt title="BT-1">');
  });

  it("Die Angaben eines Anhangs zeigen ihre Codes nur im Tooltip", () => {
    const daten = ansicht(false);
    Object.assign(daten.ansicht.anhaenge[0]!, { weitere: ["Art der Unterlage: \uE000Projekt\uE001Projekt (50)\uE002"] });
    const seite = mit(daten, "application/xml");
    expect(seite).toContain('title="Projekt (50)"');
    expect(seite).not.toMatch(/[\uE000-\uE002]/);
  });

  it("MINIMUM und BASIC-WL zeigen zuerst das PDF", () => {
    const seite = mit(ansicht(true), "application/pdf");
    expect(seite).toContain('aria-pressed="true">PDF</button>');
    expect(seite).toContain("beleg-ansicht");
  });

  it("Unlesbares oder zu großes XML nennt den Grund", () => {
    expect(mit({ art: "unlesbar" }, "application/xml")).toContain("Das XML dieser Rechnung lässt sich nicht lesen.");
    expect(mit({ art: "zu_gross" }, "application/xml")).toContain("zu groß für die Darstellung");
  });

  it("Solange die Antwort fehlt, steht ein PDF ohne ausgelesene E-Rechnung sofort da (#3902)", () => {
    antwort.daten = undefined;
    expect(html("application/pdf", "beleg.pdf", "ki")).toContain('<div class="beleg-ansicht">');
    expect(html("application/pdf", "beleg.pdf", null)).toContain('<div class="beleg-ansicht">');
    // Von der KI neu gelesen, aber als E-Rechnung erkannt (#4058): Das PDF würde sonst gleich wieder ersetzt
    expect(html("application/pdf", "beleg.pdf", "ki", true)).toContain('role="status"');
    expect(html("application/pdf", "beleg.pdf", "ki", null)).toContain('role="status">Vorschau wird geladen …</p>');
    for (const extractedBy of ["zugferd", "xrechnung", undefined]) {
      expect(html("application/pdf", "beleg.pdf", extractedBy)).toContain('role="status">Vorschau wird geladen …</p>');
    }
    antwort.daten = { art: "keine" };
  });

  it("Ladefehler: beim PDF mit der Datei darunter, beim XML nur der Hinweis mit Weg zur Datei (#3902)", () => {
    antwort.daten = undefined;
    antwort.fehler = true;
    try {
      expect(html("application/pdf")).toContain('<div class="beleg-ansicht">');
      const xml = html("application/xml", "rechnung.xml");
      expect(xml).toContain('role="alert"');
      expect(xml).toContain('href="/api/beleg/b1"');
      expect(xml).not.toContain("keine Vorschau");
    } finally {
      antwort.daten = { art: "keine" };
      antwort.fehler = false;
    }
  });
});
