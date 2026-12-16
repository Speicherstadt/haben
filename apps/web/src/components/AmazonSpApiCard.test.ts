import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AmazonAbruf } from "./AmazonAbruf.tsx";
import type { ImportMessage } from "./BankImportMeldungen.tsx";

vi.mock("../server/functions/amazon.ts", () => ({
  saveAmazonSpConnectionFn: vi.fn(),
  saveAmazonZeitplanFn: vi.fn(),
  removeAmazonSpConnectionFn: vi.fn(),
  amazonDatenabrufStartenFn: vi.fn(),
  amazonDatenabrufStandFn: vi.fn(),
  amazonDatenabrufAbbrechenFn: vi.fn(),
}));
vi.mock("../server/functions/bank-csv.ts", () => ({ importBankCsv: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({ Link: () => null, useRouter: () => ({ invalidate: vi.fn() }) }));
import { AmazonAbrufOben, AmazonSpApiCard } from "./AmazonSpApiCard.tsx";

const data = {
  configured: true,
  keyHint: "AB12",
  zeitplanUpdatedAt: null,
  konten: 1,
  pruefIntervall: "taeglich",
  pruefStunde: 6,
  aktiv: true,
  lastCheckAt: null,
  lastError: null,
  unvollstaendig: false,
  naechstePruefung: { tag: "2026-12-06", stunde: 6 },
} as Parameters<typeof AmazonSpApiCard>[0]["data"];

/** Ein laufender Abruf, gestartet an `quelle` */
const abruf = (quelle: AmazonAbruf["quelle"]): AmazonAbruf => ({
  laeuft: true,
  stand: {
    laeuft: true,
    gestartet: "2026-11-29T15:00:00.000Z",
    phase: "laden",
    nummer: 1,
    gesamt: 3,
    wartenBis: null,
    zuletzt: null,
    abbrechenAngefragt: false,
    meldungen: [],
  } as AmazonAbruf["stand"],
  quelle,
  abbrechenAngefragt: false,
  start: vi.fn(),
  abbrechen: vi.fn(),
  meldungenSchliessen: vi.fn(),
});

const render = (quelle: AmazonAbruf["quelle"], werte = data) =>
  renderToStaticMarkup(createElement(AmazonSpApiCard, { data: werte, abruf: abruf(quelle), meldungen: [], onCloseMeldungen: () => {} }));

const mit = (werte: Partial<Parameters<typeof AmazonSpApiCard>[0]["data"]>) => ({ ...data, ...werte }) as Parameters<typeof AmazonSpApiCard>[0]["data"];

describe("AmazonSpApiCard: automatischer Abruf (#2562)", () => {
  it("zeigt letzten und nächsten Abruf", () => {
    const html = render("abschnitt", mit({ lastCheckAt: new Date("2026-12-05T05:23:00.000Z"), naechstePruefung: { tag: "2026-12-06", stunde: 6 } }));
    expect(html).toContain("Letzter Abruf:");
    expect(html).toContain("Nächster Abruf: 06.12.2026 ab 06:00.");
    // Intervall und Stunde stehen im Formular darunter, nicht noch einmal in der Meldung
    expect(html).not.toContain("Zeitplan: täglich ab 06:00.");
  });

  it("aus: kein nächster Termin, aber der Stand bleibt sichtbar", () => {
    const html = render("abschnitt", mit({ aktiv: false, naechstePruefung: null }));
    expect(html).toContain("Solange der Zeitplan aus ist, ruft Haben nicht von selbst ab.");
    expect(html).not.toContain("Nächster Abruf:");
  });

  it("Fehler: nennt ihn und den nächsten Versuch", () => {
    const html = render("abschnitt", mit({ lastError: "Amazon antwortet nicht", naechstePruefung: null }));
    expect(html).toContain("Letzter Abruf fehlgeschlagen: Amazon antwortet nicht");
    expect(html).toContain("Der nächste Versuch erfolgt automatisch nach etwa einem Tag.");
  });

  it("Fehler bei ausgeschaltetem Zeitplan: kein automatischer Versuch", () => {
    const html = render("abschnitt", mit({ aktiv: false, lastError: "Amazon antwortet nicht", naechstePruefung: null }));
    expect(html).toContain("Letzter Abruf fehlgeschlagen: Amazon antwortet nicht");
    expect(html).toContain("Solange der Zeitplan aus ist, versucht es Haben nicht von selbst.");
    expect(html).not.toContain("Der nächste Versuch erfolgt automatisch nach etwa einem Tag.");
  });

  it("Fehler nach einem Zeitlimit: der nächste stündliche Lauf macht weiter, nicht erst nach einem Tag", () => {
    // Ein Report scheiterte, danach das Zeitlimit: last_error und unvollstaendig stehen zusammen (#2562)
    const html = render("abschnitt", mit({ lastError: "Report R-1-2: Die Datei ist keine Amazon-Abrechnung", unvollstaendig: true, naechstePruefung: null }));
    expect(html).toContain("Letzter Abruf fehlgeschlagen: Report R-1-2: Die Datei ist keine Amazon-Abrechnung");
    expect(html).toContain("Der Abruf wird beim nächsten Lauf fortgesetzt.");
    expect(html).not.toContain("nach etwa einem Tag");
  });

  it("Fehler nach einem Zeitlimit bei ausgeschaltetem Zeitplan: kein automatisches Fortsetzen", () => {
    const html = render(
      "abschnitt",
      mit({ aktiv: false, lastError: "Report R-1-2: Die Datei ist keine Amazon-Abrechnung", unvollstaendig: true, naechstePruefung: null }),
    );
    expect(html).toContain("Letzter Abruf fehlgeschlagen: Report R-1-2: Die Datei ist keine Amazon-Abrechnung");
    expect(html).toContain("Solange der Zeitplan aus ist, versucht es Haben nicht von selbst.");
    expect(html).toContain("Ein unterbrochener Abruf wird nach dem Fortsetzen weitergeführt.");
    expect(html).not.toContain("Der Abruf wird beim nächsten Lauf fortgesetzt.");
  });

  it("bietet Intervall, volle Stunde und die Pause an", () => {
    const html = render("abschnitt");
    expect(html).toContain("Zeitplan aktiv");
    expect(html).toContain("Zeitplan speichern");
    expect(html).toContain("Intervall");
    expect(html).toContain("Täglich");
    expect(html).toContain("06:00");
  });

  it("nennt nur den Zeitpunkt der letzten Zeitplanänderung", () => {
    const html = render("abschnitt", mit({ zeitplanUpdatedAt: new Date("2026-12-01T10:00:00Z") }));
    expect(html).toContain("Zeitplan zuletzt geändert:");
    expect(html).not.toContain("Zugang zuletzt geändert:");
  });
});

/*
 * Maintainer-Prüfung #2042, Punkt 2: eine Statuszeile je Seite. Startet der Abruf an der Zeile unter Verbindungen
 * (quelle „seite“), steht die Statuszeile oben im Bereich „Automatischer Abruf“; der Abschnitt darf sie nicht noch einmal zeigen.
 */
describe("AmazonSpApiCard: eine Statuszeile je Seite (#2042)", () => {
  it("im Abschnitt gestartet: Statuszeile im Abschnitt", () => {
    expect(render("abschnitt")).toContain("Report 1 von 3 …");
  });

  it("an der Zeile gestartet: keine zweite Statuszeile im Abschnitt", () => {
    expect(render("seite")).not.toContain("Report 1 von 3 …");
  });

  // Nach dem Neuladen während eines Laufs weiß die Seite nicht, wo er gestartet wurde (quelle null). Der Abschnitt ist
  // dann eingeklappt; der Fortschritt gehört nach oben, nicht in den Abschnitt.
  it("nach dem Neuladen: keine Statuszeile im eingeklappten Abschnitt", () => {
    expect(render(null)).not.toContain("Report 1 von 3 …");
  });
});

/*
 * Seite Verbindungen: oben (AmazonAbrufOben) und im Abschnitt zusammen genau eine Statuszeile und jede Meldung einmal,
 * gleich wo der Abruf gestartet wurde. Unbekannt wo (null, nach dem Neuladen) steht beides oben.
 */
describe("Seite Verbindungen: Fortschritt des Amazon-Abrufs genau einmal (#2042)", () => {
  const meldungen: ImportMessage[] = [{ tone: "ok", text: "Abrechnung 4711 übernommen." }];
  const seite = (quelle: AmazonAbruf["quelle"]) => {
    const oben = renderToStaticMarkup(createElement(AmazonAbrufOben, { abruf: abruf(quelle), meldungen, onCloseMeldungen: () => {} }));
    const abschnitt = renderToStaticMarkup(createElement(AmazonSpApiCard, { data, abruf: abruf(quelle), meldungen, onCloseMeldungen: () => {} }));
    return { oben, abschnitt };
  };
  const anzahl = (html: string, text: string) => html.split(text).length - 1;

  it.each([
    [null, "oben"],
    ["seite", "oben"],
    ["abschnitt", "abschnitt"],
  ] as const)("gestartet %s: Statuszeile und Meldung nur %s", (quelle, wo) => {
    const { oben, abschnitt } = seite(quelle);
    const dort = wo === "oben" ? oben : abschnitt;
    expect(anzahl(oben + abschnitt, "Report 1 von 3 …")).toBe(1);
    expect(anzahl(oben + abschnitt, "Abrechnung 4711 übernommen.")).toBe(1);
    expect(dort).toContain("Report 1 von 3 …");
    expect(dort).toContain("Abrechnung 4711 übernommen.");
  });

  it("oben mit Abbrechen, weil der Abschnitt eingeklappt sein kann", () => {
    expect(seite(null).oben).toContain("Abbrechen");
  });
});
