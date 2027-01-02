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
    gewerbe: null,
    umsatzsteuer: UMSATZSTEUER,
    sondervorauszahlungen: [],
    konten: [
      { id: "s", name: "Steuerkonto", stand: 300_000, datum: "2026-11-18", bankstand: null },
      { id: "t", name: "Tagesgeld", stand: 400_000, datum: "2026-11-10", bankstand: null },
    ],
    vorhanden: 700_000,
    ...teil,
  };
  const { satz, gezahlt, vorhanden, gewerbe } = basis;
  const gewinn = basis.gewinn + (basis.gewinnanteile?.bisHeute ?? 0);
  const umsatzsteuer = basis.sondervorauszahlungen.reduce((summe, s) => summe + s.betrag, basis.umsatzsteuer.betrag);
  return {
    ...basis,
    ergebnis: satz === null ? null : steuerRuecklage({ gewinn, satz, gezahlt, gewerbe: typeof gewerbe === "object" ? gewerbe : null, umsatzsteuer, vorhanden }),
  };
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
    expect(t).toContain("Die Schätzung");
    expect(t).toContain("Haben berechnet die Einkommensteuer nicht und bucht hier nichts.");
    expect(t).toContain("im Bankabgleich für 2026 zugeordnet hast. Einkommensteuer, Soli und Kirchensteuer vom Privatkonto fehlen.");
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
    const seite = html({ konten: [{ id: "s", name: "Steuerkonto", stand: -5_000, datum: "2026-11-18", bankstand: null }], vorhanden: -5_000 });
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
  const OHNE_ANTEILE = "Die Gewerbesteuer rechnet nur mit dem Gewinn deines Betriebs, ohne die Gewinnanteile (§ 8 Nr. 8, § 9 Nr. 2 GewStG).";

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

  it.each(["inhaber", "steuerberatung"])("mit Gewerbesteuer (%s): Gewinnanteile zählen nur im Anteil und nicht in der Gewerbesteuer", (rolle) => {
    const gewerbe = { hebesatz: 410, betrag: 509_220, gezahlt: 300_000, vorgeschlagen: false };
    const t = text({ gewinn: 6_000_000, gewinnanteile, gewerbe }, rolle);
    // 30 % von 69.000 € sind 20.700 €; die Gewerbesteuer bleibt bei der aus 60.000 €
    expect(t).toContain(`60.000,00 € ${ZEILE} 9.000,00 € Davon 30 % 20.700,00 €`);
    expect(t).toContain("Gewerbesteuer (Hebesatz 410 %) 5.092,20 €");
    expect(t).toContain("Zurückzulegen 18.692,20 €");
    expect(t).toContain(OHNE_ANTEILE);
  });

  it("den Hinweis zur Gewerbesteuer gibt es nur, wenn beides in der Rechnung steht", () => {
    const gewerbe = { hebesatz: 410, betrag: 0, gezahlt: 0, vorgeschlagen: false };
    expect(text({ gewinnanteile })).not.toContain("Gewerbesteuer");
    expect(text({ gewerbe })).not.toContain(OHNE_ANTEILE);
    expect(text({ gewinnanteile, gewerbe: "ohneHebesatz" })).not.toContain(OHNE_ANTEILE);
  });

  it("die Steuerberatung sieht Zeile und „bitte prüfen“, aber kein Formular", () => {
    expect(text({ jahr: 2027, gewinnanteile }, "steuerberatung")).toContain(`${ZEILE} Bitte prüfen Schätzung aus 2026`);
    expect(html({ jahr: 2027, gewinnanteile }, "steuerberatung")).not.toMatch(/<form|<input|<details/);
  });

  it("der Anhaltspunkt für den Prozentsatz nennt die Gewinnanteile nur, wenn es welche gibt", () => {
    expect(text({ gewinnanteile })).toContain("durch den damaligen Gewinn samt Gewinnanteilen teilen.");
    expect(text()).toContain("durch den damaligen Gewinn teilen.");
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

  it("weist auf den laufenden Zeitraum und das Vorjahr hin", () => {
    const laufend = "Die Umsatzsteuer ab November 2026 ist noch nicht eingerechnet, weil der Zeitraum noch läuft.";
    const vorjahr = "Stehen für 2025 noch der Steuerbescheid oder die Umsatzsteuer-Jahreserklärung aus, leg auch dafür etwas zurück.";
    expect(ruecklageHinweise(bericht())).toEqual(expect.arrayContaining([laufend, vorjahr]));
    expect(ruecklageHinweise(bericht({ umsatzsteuer: { ...UMSATZSTEUER, laufendAb: null } }))).not.toContain(laufend);
  });

  it("zeigt die Gewerbesteuer und den Rest auch für die Steuerberatung, ohne Bearbeitung", () => {
    const gewerbe = { hebesatz: 410, betrag: 509_220, gezahlt: 300_000, vorgeschlagen: false };
    const beispiel = { gewerbe, gewinn: 6_000_000 };
    for (const rolle of ["inhaber", "steuerberatung"]) {
      const t = text(beispiel, rolle);
      expect(t).toContain("Vorauszahlungen 2026 für Einkommensteuer, Soli und Kirchensteuer");
      expect(t).toContain("Gewerbesteuer (Hebesatz 410 %) 5.092,20 €");
      expect(t).toContain("Gezahlte Gewerbesteuer-Vorauszahlungen -3.000,00 €");
      expect(t).toContain("Noch für die Gewerbesteuer 2.092,20 €");
      expect(t).toContain("Zurückzulegen 15.992,20 €");
      expect(t).toContain("Es fehlen 8.992,20 €");
      expect(t).toContain("§ 35 EStG");
      expect(t).not.toContain("Gewerbesteuer ist nicht eingerechnet");
    }
    expect(html(beispiel, "steuerberatung")).not.toMatch(/<form|<input|href=/);
    const vorschlag = { gewerbe: { ...gewerbe, vorgeschlagen: true } };
    expect(text(vorschlag)).toContain("Prüfe Hebesatz und Gewerbeverlust in der Jahreserklärung.");
    expect(text(vorschlag, "steuerberatung")).toContain("Vorschlag aus dem Vorjahr");
    expect(text(vorschlag, "steuerberatung")).not.toContain("Prüfe Hebesatz");
    expect(text({ gewerbe: { ...gewerbe, gezahlt: 600_000 } })).toContain("Noch für die Gewerbesteuer 0,00 €");
    expect(text()).not.toMatch(/Gewerbesteuer|§ 35 EStG/);
  });

  it("fehlender Hebesatz verlinkt nur für Berechtigte ins laufende Jahr, mehrere Betriebe bleiben ohne Betrag", () => {
    const fehlt = { gewerbe: "ohneHebesatz" } as const;
    expect(text(fehlt)).toContain("Gewerbesteuer ist nicht eingerechnet");
    expect(text(fehlt)).toContain("Hebesatz in der Jahreserklärung 2026 eintragen");
    expect(html(fehlt, "steuerberatung")).not.toContain("href=");
    expect(text(fehlt, "steuerberatung")).toContain("Hebesatz");
    expect(text({ gewerbe: "mehrereBetriebe" })).toContain("mehreren Betrieben");
    expect(html({ gewerbe: "mehrereBetriebe" })).not.toContain("jahreserklaerung");
    for (const gewerbe of ["ohneHebesatz", "mehrereBetriebe"] as const) {
      expect(text({ gewerbe })).not.toContain("Noch für die Gewerbesteuer");
      expect(text({ gewerbe })).toContain("Zurückzulegen 7.900,00 €");
    }
  });

  it.each(["ohneHebesatz", "mehrereBetriebe"] as const)("kennzeichnet Ergebnis und Ansage ohne Gewerbesteuer bei %s", (gewerbe) => {
    const gedeckt = { gewerbe, vorhanden: 790_000 };
    expect(text(gedeckt)).toContain("Gedeckt (ohne Gewerbesteuer)");
    expect(text({ gewerbe })).toContain("Es fehlen 900,00 € (ohne Gewerbesteuer)");
    for (const gespeichert of ["Prozentsatz gespeichert.", "Gewinnanteile für 2026 gespeichert."]) {
      expect(ruecklageMeldung(gespeichert, bericht(gedeckt))).toBe(`${gespeichert} Gedeckt (ohne Gewerbesteuer).`);
      expect(ruecklageMeldung(gespeichert, bericht({ gewerbe, vorhanden: null }))).toContain("(ohne Gewerbesteuer)");
    }
  });

  it("lässt den Zusatz bei einem langen Fehlbetrag am Handy separat umbrechen", () => {
    const seite = html({ gewerbe: "ohneHebesatz", gewinn: 400_000_000, gezahlt: 0, vorhanden: 0 });
    // Das Statuswort bleibt in einer Zeile. Nur das Detail kann bei 320 px darunter stehen.
    expect(seite).toMatch(/class="status-text">Es fehlen 1.201.900,00[^<]*<\/span>/);
    expect(seite).toContain('class="status-detail">(ohne Gewerbesteuer)</span>');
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

  it("nennt den Stand der Bank mit seinem Tag, wenn der letzte Import keinen Kontostand nannte (#4343)", () => {
    const konten = (danach: "eingerechnet" | "luecke") => [
      { id: "s", name: "Steuerkonto", stand: 300_000, datum: "2026-11-18", bankstand: { stand: 300_000, vom: "2026-11-14", danach } },
    ];
    expect(text({ konten: konten("eingerechnet") })).toContain("Steuerkonto, Stand der Bank vom 14.11.2026 plus Umsätze danach 3.000,00 €");
    expect(text({ konten: konten("luecke") })).toContain("Steuerkonto, Stand der Bank vom 14.11.2026, danach fehlt ein Auszug 3.000,00 €");
  });

  it("nennt die Befreiung von der Voranmeldung und Konten ohne Stand", () => {
    const umsatzsteuer = { betrag: 0, bis: null, ohneVoranmeldung: [], laufendAb: null, befreitBis: null, befreit: true };
    expect(text({ umsatzsteuer })).toContain("Offene Umsatzsteuer 0,00 €");
    const hinweise = ruecklageHinweise(bericht({ umsatzsteuer, konten: [{ id: "s", name: "Steuerkonto", stand: null, datum: null, bankstand: null }] }));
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
