import { steuerRuecklage } from "@haben/core";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SteuerRuecklageBericht } from "../server/modules/liquiditaet/index.ts";
import { ruecklageMeldung } from "../lib/use-ruecklage-speichern.ts";
import { gewinnanteileEingabe } from "./GewinnanteileForm.tsx";
import { ruecklageHinweise, ruecklageSatzEingabe, SteuerRuecklageKarte } from "./SteuerRuecklageKarte.tsx";

vi.mock("../server/functions/liquiditaet.ts", () => ({ saveGewinnanteile: vi.fn(), saveRuecklageSatz: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({ invalidate: vi.fn() }),
  Link: ({ children, to }: { children: ReactNode; to: string }) => createElement("a", { href: to }, children),
}));

const UMSATZSTEUER = {
  betrag: 190_000,
  bis: { year: 2026, month: 10 },
  ohneVoranmeldung: [],
  laufendAb: { year: 2026, month: 11 },
  befreitBis: null,
  befreit: false,
};

/** 30 % von 40.000 €, 6.000 € gezahlt, 1.900 € Umsatzsteuer: 7.900 € zurückzulegen */
function bericht(teil: Partial<SteuerRuecklageBericht> = {}): SteuerRuecklageBericht {
  const basis = {
    jahr: 2026,
    satz: 3_000,
    gewinn: 4_000_000,
    gewinnanteile: null,
    gezahlt: 600_000,
    keineVorauszahlungen: false,
    gewerbe: false,
    umsatzsteuer: UMSATZSTEUER,
    sondervorauszahlungen: [],
    konten: [
      { id: "s", name: "Steuerkonto", stand: 300_000, datum: "2026-11-18" },
      { id: "t", name: "Tagesgeld", stand: 400_000, datum: "2026-11-10" },
    ],
    vorhanden: 700_000,
    ...teil,
  };
  const { satz, gezahlt, vorhanden } = basis;
  const gewinn = basis.gewinn + (basis.gewinnanteile?.bisHeute ?? 0);
  const umsatzsteuer = basis.sondervorauszahlungen.reduce((summe, s) => summe + s.betrag, basis.umsatzsteuer.betrag);
  return { ...basis, ergebnis: satz === null ? null : steuerRuecklage({ gewinn, satz, gezahlt, umsatzsteuer, vorhanden }) };
}

/** Text der Karte ohne Auszeichnung */
const html = (teil?: Partial<SteuerRuecklageBericht>, rolle = "inhaber") =>
  renderToStaticMarkup(createElement(SteuerRuecklageKarte, { bericht: bericht(teil), heute: "2026-11-20", rolle }));
const text = (teil?: Partial<SteuerRuecklageBericht>, rolle?: string) =>
  html(teil, rolle)
    .replace(/<[^>]+>/g, " ")
    .replace(/[\s\u00a0]+/g, " ");

describe("Steuer-Rücklage: Karte (#1629)", () => {
  it("zeigt die Rechnung, den Stand der Konten mit Datum und was fehlt", () => {
    const t = text();
    for (const teil of [
      "Es fehlen 900,00 €",
      "Gewinn 01.01.2026–20.11.2026 40.000,00 €",
      "Davon 30 % 12.000,00 €",
      "Gezahlte Vorauszahlungen 2026 -6.000,00 €",
      "Noch für die Einkommensteuer 6.000,00 €",
      "Offene Umsatzsteuer bis Oktober 2026 1.900,00 €",
      "Zurückzulegen 7.900,00 €",
      "Steuerkonto, Stand 18.11.2026 3.000,00 €",
      "Tagesgeld, Stand 10.11.2026 4.000,00 €",
      "Vorhanden 7.000,00 €",
    ])
      expect(t).toContain(teil);
  });

  it("sagt, dass es eine Schätzung ist, nichts bucht und nur zugeordnete Vorauszahlungen abzieht", () => {
    const t = text();
    expect(t).toContain("Eine Schätzung, kein Steuerbescheid: Haben berechnet die Einkommensteuer nicht und bucht hier nichts.");
    expect(t).toContain("die im Bankabgleich zugeordnet sind. Was du von einem Privatkonto gezahlt hast, fehlt, auch wenn das Konto in Haben steht.");
  });

  it("meldet „Gedeckt“, wenn die Konten reichen", () => {
    expect(text({ vorhanden: 790_000 })).toContain("Gedeckt Gewinn");
  });

  it("frühere Zeiträume ohne Voranmeldung: sagt, dass sie eingerechnet sind, mit dem Weg zur Voranmeldung", () => {
    const umsatzsteuer = { ...UMSATZSTEUER, ohneVoranmeldung: [9, 10].map((month) => ({ year: 2026, month })) };
    expect(text({ vorhanden: 790_000, umsatzsteuer })).toContain("Gedeckt Gewinn");
    expect(text({ umsatzsteuer })).toContain(
      "Die Umsatzsteuer für September und Oktober 2026 ist nach deinen Buchungen eingerechnet, weil die Voranmeldung noch fehlt. Schon anders abgegeben und bezahlt? Vermerke beides unter Umsatzsteuer. Zur Voranmeldung",
    );
    expect(html({ umsatzsteuer })).toContain('href="/umsatzsteuer"');
    expect(html()).not.toContain('href="/umsatzsteuer"');
  });

  it("angemeldete Sondervorauszahlungen stehen als eigene Zeilen und zählen mit", () => {
    const t = text({ sondervorauszahlungen: [{ jahr: 2027, betrag: 90_000 }] });
    expect(t).toContain("Offene Umsatzsteuer bis Oktober 2026 1.900,00 € USt-Sondervorauszahlung 2027 900,00 € Zurückzulegen 8.800,00 €");
    expect(text()).not.toContain("Sondervorauszahlung");
  });

  it("ohne Steuer- oder Rücklagekonto: ein Hinweis statt eines Ergebnisses", () => {
    const t = text({ konten: [], vorhanden: null });
    expect(t).toContain("Kein Konto hat den Zweck „Steuerkonto“ oder „Rücklagen“");
    expect(t).toContain("Zurückzulegen 7.900,00 €");
    expect(t).not.toMatch(/Es fehlen|Gedeckt|Vorhanden/);
  });

  it("ein überzogenes Konto steht in der Farbe für Gefahr, Abzüge bleiben schwarz", () => {
    const seite = html({ konten: [{ id: "s", name: "Steuerkonto", stand: -5_000, datum: "2026-11-18" }], vorhanden: -5_000 });
    expect(seite.match(/class="num betrag-negativ">-50,00/g)).toHaveLength(2);
    expect(html()).not.toContain("betrag-negativ");
  });

  it("ohne Prozentsatz nur Erklärung und Feld", () => {
    const t = text({ satz: null });
    expect(t).toContain("Anteil vom Gewinn (%)");
    expect(t).not.toMatch(/Zurückzulegen|Es fehlen|Gedeckt/);
  });

  it("die Steuerberatung sieht die Rechnung ohne Feld und ohne Links auf gesperrte Seiten", () => {
    const umsatzsteuer = { ...UMSATZSTEUER, betrag: 0, ohneVoranmeldung: [{ year: 2026, month: 9 }] };
    const seite = html({ umsatzsteuer, konten: [], vorhanden: null }, "steuerberatung");
    expect(seite).toContain("Zurückzulegen");
    expect(seite).not.toMatch(/<form|<input|href=/);
    expect(text({ satz: null }, "steuerberatung")).toContain("Noch kein Prozentsatz eingetragen.");
  });
});

describe("Steuer-Rücklage: Gewinnanteile aus Gesellschaften (#4219)", () => {
  /** 12.000 € im Jahr, Ende September 9.000 € */
  const gewinnanteile = { jahr: 2026, zeilen: [{ bezeichnung: "Atelier Nord GbR", betrag: 1_200_000 }], imJahr: 1_200_000, bisHeute: 900_000 };
  const ZEILE = "Gewinnanteile aus Gesellschaften, geschätzt (12.000,00 € im Jahr)";

  it("stehen als eigene Zeile unter dem Gewinn und zählen im Anteil mit", () => {
    expect(text({ gewinnanteile })).toContain(`40.000,00 € ${ZEILE} 9.000,00 € Davon 30 % 14.700,00 €`);
    expect(text()).toContain("40.000,00 € Davon 30 % 12.000,00 €");
    expect(text()).not.toContain("geschätzt (");
  });

  it("ein erwarteter Verlust steht mit Minus und mindert den Anteil", () => {
    const verlust = { ...gewinnanteile, zeilen: [{ bezeichnung: "Atelier Nord GbR", betrag: -1_200_000 }], imJahr: -1_200_000, bisHeute: -900_000 };
    expect(text({ gewinnanteile: verlust })).toContain("geschätzt (-12.000,00 € im Jahr) -9.000,00 € Davon 30 % 9.300,00 €");
  });

  it("der Abschnitt ist eingeklappt und nennt den Stand", () => {
    expect(html()).toMatch(/<details><summary><h3 id="liq-gewinnanteile">Gewinnanteile aus Gesellschaften<\/h3>/);
    expect(text()).toContain("Gewinnanteile aus Gesellschaften nichts eingetragen");
    expect(text()).not.toContain("Gewinnanteile speichern");
    expect(text({ gewinnanteile })).toContain("Gewinnanteile aus Gesellschaften 12.000,00 € im Jahr, geschätzt");
    expect(text({ gewinnanteile })).toContain("Gewinnanteile speichern");
  });

  it("im neuen Jahr zählt die Schätzung weiter und trägt „bitte prüfen“, der Abschnitt steht offen", () => {
    const t = text({ jahr: 2027, gewinnanteile });
    expect(t).toContain(`${ZEILE} Bitte prüfen Schätzung aus 2026 9.000,00 €`);
    expect(t).toContain("Gewinnanteile aus Gesellschaften Schätzung aus 2026, bitte prüfen");
    expect(t).toContain("Für 2027 übernehmen");
    expect(html({ jahr: 2027, gewinnanteile })).toContain('<details open="">');
    expect(text({ gewinnanteile })).not.toMatch(/bitte prüfen/i);
  });

  it("sind im neuen Jahr alle Zeilen entfernt, gibt es nichts zu übernehmen", () => {
    expect(text({ jahr: 2027, gewinnanteile: { ...gewinnanteile, zeilen: [] } })).not.toContain("übernehmen");
  });

  it("ohne Prozentsatz fehlt der Abschnitt", () => {
    expect(text({ satz: null, gewinnanteile })).not.toContain("Gewinnanteile aus Gesellschaften");
  });

  it("die Steuerberatung sieht Zeile und „bitte prüfen“, aber kein Formular", () => {
    expect(text({ jahr: 2027, gewinnanteile }, "steuerberatung")).toContain(`${ZEILE} Bitte prüfen Schätzung aus 2026`);
    expect(html({ jahr: 2027, gewinnanteile }, "steuerberatung")).not.toMatch(/<form|<input|<details/);
  });

  it("der Anhaltspunkt für den Prozentsatz nennt die Gewinnanteile nur, wenn es welche gibt", () => {
    expect(text({ gewinnanteile })).toContain("durch den Gewinn jenes Jahres samt Gewinnanteilen, wenn");
    expect(text()).toContain("durch den Gewinn jenes Jahres, wenn");
  });
});

describe("Steuer-Rücklage: Eingabe der Gewinnanteile (#4219)", () => {
  const zeile = (bezeichnung: string, betrag: string) => ({ key: "a", bezeichnung, betrag });

  it("liest Bezeichnung und Betrag, auch einen Verlust", () => {
    expect(gewinnanteileEingabe([zeile(" Atelier Nord GbR ", "12.000"), { ...zeile("Werkhof OHG", "-2.500,50"), key: "b" }])).toEqual({
      anteile: [
        { bezeichnung: "Atelier Nord GbR", betrag: 1_200_000 },
        { bezeichnung: "Werkhof OHG", betrag: -250_050 },
      ],
      fehler: { "bezeichnung-a": null, "betrag-a": null, "bezeichnung-b": null, "betrag-b": null },
    });
  });

  it("meldet fehlende Angaben am Feld", () => {
    expect(gewinnanteileEingabe([zeile(" ", "viel")]).fehler).toEqual({
      "bezeichnung-a": "Trag die Gesellschaft ein, etwa „Atelier Nord GbR“.",
      "betrag-a": "Trag einen Betrag ein, etwa 12.000, einen Verlust mit Minus davor.",
    });
    expect(gewinnanteileEingabe([zeile("Werkhof OHG", "-1.000.000.000,01")]).fehler["betrag-a"]).toBe("Höchstens 1.000.000.000,00\u00a0€.");
    expect(gewinnanteileEingabe([zeile("Werkhof OHG", "0")]).fehler["betrag-a"]).toBeNull();
  });
});

describe("Steuer-Rücklage: Hinweise (#1629)", () => {
  it("keine Vorauszahlungen festgesetzt: die ganze Steuer kommt mit dem Bescheid, außer es ist etwas gezahlt", () => {
    const satz = "Nach deinen Angaben sind keine Vorauszahlungen festgesetzt. Die ganze Einkommensteuer für 2026 kommt dann auf einmal mit dem Bescheid.";
    expect(ruecklageHinweise(bericht({ keineVorauszahlungen: true, gezahlt: 0 }))).toContain(satz);
    expect(ruecklageHinweise(bericht({ keineVorauszahlungen: true }))).not.toContain(satz);
  });

  it("nennt, was noch dazukommt: laufender Zeitraum, Gewerbesteuer im Gewerbebetrieb, Vorjahr", () => {
    const laufend = "Die Umsatzsteuer ab November 2026 ist noch nicht eingerechnet, weil der Zeitraum noch läuft.";
    const gewerbesteuer = "Gewerbesteuer ist nicht eingerechnet. Liegt dein Gewerbeertrag über dem Freibetrag, leg auch dafür etwas zurück.";
    const vorjahr = "Stehen für 2025 noch der Steuerbescheid oder die Umsatzsteuer-Jahreserklärung aus, leg auch dafür etwas zurück.";
    expect(ruecklageHinweise(bericht({ gewerbe: true }))).toEqual(expect.arrayContaining([laufend, gewerbesteuer, vorjahr]));
    const ohne = ruecklageHinweise(bericht({ umsatzsteuer: { ...UMSATZSTEUER, laufendAb: null } }));
    expect(ohne).not.toContain(laufend);
    expect(ohne).not.toContain(gewerbesteuer);
  });

  it("nennt die befreiten Monate vor dem laufenden Zeitraum", () => {
    expect(ruecklageHinweise(bericht({ umsatzsteuer: { ...UMSATZSTEUER, befreitBis: { year: 2026, month: 6 } } }))).toContain(
      "Bis Juni 2026 warst du von der Voranmeldung befreit: Diese Umsatzsteuer kommt erst mit der Jahreserklärung und fehlt hier.",
    );
  });

  it("mehr vorausgezahlt als der Anteil: erklärt die 0 €", () => {
    const satz = "Du hast mehr vorausgezahlt als deinen Anteil vom Gewinn. Die Umsatzsteuer mindert das nicht.";
    expect(ruecklageHinweise(bericht({ gezahlt: 1_300_000 }))).toContain(satz);
    expect(ruecklageHinweise(bericht({ gezahlt: 1_200_000 }))).not.toContain(satz);
  });

  it("nennt die Befreiung von der Voranmeldung und Konten ohne Stand", () => {
    const umsatzsteuer = { betrag: 0, bis: null, ohneVoranmeldung: [], laufendAb: null, befreitBis: null, befreit: true };
    expect(text({ umsatzsteuer })).toContain("Offene Umsatzsteuer 0,00 €");
    const hinweise = ruecklageHinweise(bericht({ umsatzsteuer, konten: [{ id: "s", name: "Steuerkonto", stand: null, datum: null }] }));
    expect(hinweise).toContain("Du gibst keine Umsatzsteuer-Voranmeldung ab: Die Umsatzsteuer kommt erst mit der Jahreserklärung und fehlt hier.");
    expect(hinweise).toContain("Für Steuerkonto kennt Haben keinen Kontostand; das Konto zählt hier nicht mit.");
  });
});

describe("Steuer-Rücklage: Meldung nach dem Speichern (#1629)", () => {
  // Das Ergebnis steht über dem Feld, am Handy außer Sicht und ohne Ansage
  it("nennt das Ergebnis", () => {
    expect(ruecklageMeldung("Prozentsatz gespeichert.", bericht())).toBe("Prozentsatz gespeichert. Es fehlen 900,00\u00a0€.");
    expect(ruecklageMeldung("Prozentsatz gespeichert.", bericht({ vorhanden: 790_000 }))).toBe("Prozentsatz gespeichert. Gedeckt.");
  });

  it("ohne Kontostand, was zurückzulegen ist; ohne Prozentsatz, dass er weg ist", () => {
    expect(ruecklageMeldung("Prozentsatz gespeichert.", bericht({ konten: [], vorhanden: null }))).toBe(
      "Prozentsatz gespeichert. Zurückzulegen: 7.900,00\u00a0€.",
    );
    expect(ruecklageMeldung("Prozentsatz entfernt.", bericht({ satz: null }))).toBe("Prozentsatz entfernt.");
  });
});

describe("Steuer-Rücklage: Eingabe (#1629)", () => {
  it("leer heißt kein Prozentsatz, 0 bis 100 mit zwei Nachkommastellen gelten", () => {
    expect(ruecklageSatzEingabe(" ")).toEqual({ satz: null, fehler: null });
    expect(ruecklageSatzEingabe("32,5 %")).toEqual({ satz: 3_250, fehler: null });
    expect(ruecklageSatzEingabe("0")).toEqual({ satz: 0, fehler: null });
    expect(ruecklageSatzEingabe("100")).toEqual({ satz: 10_000, fehler: null });
  });

  it.each(["100,01", "-5", "viel"])("%s meldet das Feld", (wert) => {
    expect(ruecklageSatzEingabe(wert)).toEqual({
      satz: null,
      fehler: "Trag einen Prozentsatz von 0 bis 100 ein, etwa 32,5, oder lass das Feld leer.",
    });
  });
});
