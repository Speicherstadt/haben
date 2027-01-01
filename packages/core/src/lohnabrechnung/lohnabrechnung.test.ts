import { describe, expect, it } from "vitest";
import { lohnsteuer } from "../lohnsteuer/index.ts";
import { lohnabrechnung, type LohnabrechnungEingabe, type LohnDienstwagen, type LohnStammdaten, monatsgrenzen } from "./index.ts";

/**
 * Abrechnung aus den Stammdaten. Lohnsteuer und Soli kommen aus Antworten des BMF-Steuerrechners
 * (packages/core/test-fixtures/lohnsteuer/bmf-2026-abruf.json, Abruf vom 04.11.2026), die SV-Beiträge aus den Beispielen
 * in sozialversicherung.test.ts; hier geprüft wird, welche Eingaben die Stammdaten ergeben und wie die Summen entstehen.
 */

/** Gesellschafter-Geschäftsführer, freiwillig gesetzlich versichert, kinderlos, evangelisch */
const GGF: LohnStammdaten = {
  art: "ggf",
  monatsgehalt: 6000_00,
  eintritt: "2024-01-01",
  austritt: null,
  steuerklasse: 1,
  faktor: 1000,
  kinderfreibetraege: 0,
  konfession: "ev",
  kv: { art: "gesetzlich", zusatzbeitrag: 290 },
  pflege: { kinderlosenzuschlag: true, kinderUnter25: 0 },
  umlagen: { u1: null, u2: 0 },
  minijob: { rvBefreit: false, pauschsteuer: false },
};

const MINIJOB: LohnStammdaten = {
  ...GGF,
  art: "minijob",
  monatsgehalt: 603_00,
  konfession: null,
  umlagen: { u1: 0, u2: 0 },
  minijob: { rvBefreit: false, pauschsteuer: true },
};

const ANGESTELLT: LohnStammdaten = {
  ...GGF,
  art: "beschaeftigt",
  monatsgehalt: 4000_00,
  konfession: null,
  kv: { art: "gesetzlich", zusatzbeitrag: 310 },
  pflege: { kinderlosenzuschlag: false, kinderUnter25: 4 },
  umlagen: { u1: 160, u2: 44 },
};

/** Dienstwagen mit Verbrenner, Bruttolistenpreis 50.000 €, ohne Fahrten zur ersten Tätigkeitsstätte: 500 € im Monat */
const WAGEN: LohnDienstwagen = { listenpreis: 50_000_00, antrieb: "verbrenner", entfernungKm: 0, ab: "2024-01-01", bis: null };

const eingabe = (stammdaten: LohnStammdaten, mehr: Partial<LohnabrechnungEingabe> = {}): LohnabrechnungEingabe => ({
  jahr: 2026,
  monat: 10,
  stammdaten,
  geburtsdatum: "1980-04-12",
  bundesland: "HB",
  ...mehr,
});

function rechne(e: LohnabrechnungEingabe) {
  const r = lohnabrechnung(e);
  if (!r.ok) throw new Error(r.meldung);
  return r;
}

describe("Stufe A: Gesellschafter-Geschäftsführer ohne SV-Pflicht", () => {
  it("2025: Geschäftsführergehalt ohne Rentenversicherung nach dem BMF-Prüffall für 6.000 € und 2,9 % Zusatzbeitrag", () => {
    // https://www.bmf-steuerrechner.de/interface/2025Version1.xhtml, siehe bmf-2025.json
    const r = rechne(eingabe({ ...GGF, konfession: null }, { jahr: 2025, monat: 1 }));
    expect(r).toMatchObject({ lohnsteuer: 1318_66, soli: 0, kirchensteuer: 0, netto: 4681_34 });
  });

  it("rechnet Lohnsteuer ohne Renten- und Arbeitslosenversicherung und Kirchensteuer zu 9 %", () => {
    // BMF: LZZ 2, RE4 6.000 €, StKl I, KRV 1, ALV 1, KVZ 2,9 %, PVZ 1, R 1 → LSt 1.289,33 €, Soli 0, BK 1.289,33 €
    const r = rechne(eingabe(GGF));
    expect([r.lohnsteuer, r.soli]).toEqual([1289_33, 0]);
    expect(r.kirchensteuer).toBe(116_03); // 9 % von 1.289,33 € = 116,0397 €, Bruchteile eines Cents entfallen
    expect(r.sv.arbeitnehmer).toBe(0);
    expect(r.sv.arbeitgeber).toBe(0);
    expect(r.netto).toBe(6000_00 - 1289_33 - 116_03);
    expect(r.auszahlung).toBe(r.netto);
    expect(r).toMatchObject({
      stufe: "A",
      brutto: 6000_00,
      steuerBrutto: 6000_00,
      svBrutto: 0,
      pauschalBrutto: 0,
      sachbezugKfz: 0,
      svTage: 0,
      steuertage: 30,
    });
    expect(r.bestandteile).toEqual([
      {
        bezeichnung: "Geschäftsführergehalt",
        betrag: 6000_00,
        laufend: true,
        steuerpflichtig: true,
        pauschalBesteuert: false,
        svPflichtig: false,
        gesamtbrutto: true,
      },
    ]);
  });

  it("rechnet mit Soli und ohne Kirchensteuer", () => {
    // BMF: LZZ 2, RE4 9.000 €, StKl I, KRV 1, ALV 1, KVZ 2,5 % → LSt 2.562,33 €, Soli 103,11 €
    const r = rechne(
      eingabe({
        ...GGF,
        monatsgehalt: 9000_00,
        konfession: null,
        kv: { art: "gesetzlich", zusatzbeitrag: 250 },
        pflege: { kinderlosenzuschlag: false, kinderUnter25: 0 },
      }),
    );
    expect([r.lohnsteuer, r.soli, r.kirchensteuer]).toEqual([2562_33, 103_11, 0]);
  });

  it("Kirchensteuer 8 % in Bayern", () => {
    expect(rechne(eingabe(GGF, { bundesland: "BY" })).kirchensteuer).toBe(103_14); // 8 % von 1.289,33 € = 103,1464 €
  });

  it("gibt privat Versicherten den Basisbeitrag mit (PKV, PKPV), ohne Zuschuss", () => {
    const r = rechne(eingabe({ ...GGF, konfession: null, kv: { art: "privat", basisbeitrag: 600_00, arbeitgeberzuschuss: 0 } }));
    const pap = lohnsteuer(2026, { LZZ: 2, RE4: 6000_00, STKL: 1, KRV: 1, ALV: 1, PKV: 1, PKPV: 600_00, PKPVAGZ: 0 });
    expect(pap.ok && [pap.LSTLZZ, pap.SOLZLZZ]).toEqual([r.lohnsteuer, r.soli]);
  });

  it("rechnet mit dem Entgelt des Monats statt des Monatsgehalts", () => {
    expect(rechne(eingabe(GGF, { entgelt: 9000_00 })).brutto).toBe(9000_00);
  });
});

describe("Lohnsteuer 2027 vorläufig nach dem PAP 2026 (#2327)", () => {
  it.each([
    ["ohne Dienstwagen", GGF],
    ["mit Dienstwagen", { ...GGF, dienstwagen: { ...WAGEN, ab: "2026-01-01", bis: null } }],
  ])("rechnet den Geschäftsführer %s wie 2026 und sagt, dass die Lohnsteuer vorläufig ist", (_, stammdaten) => {
    const { hinweise, ...r } = rechne(eingabe(stammdaten, { jahr: 2027, monat: 1 }));
    const { hinweise: ohne, ...vorjahr } = rechne(eingabe(stammdaten, { jahr: 2026, monat: 1 }));
    expect(r).toEqual(vorjahr);
    expect(r.lohnsteuer).toBeGreaterThan(0);
    expect(ohne).toEqual([]);
    expect(hinweise).toEqual([expect.stringMatching(/^Lohnsteuer vorläufig: Der Programmablaufplan 2027 fehlt noch\./)]);
  });

  it("nicht beim Minijob: Die Pauschsteuer kommt nicht aus dem PAP", () => {
    expect(rechne(eingabe(MINIJOB, { jahr: 2027, monat: 1 })).hinweise).toEqual([]);
  });
});

describe("Altersentlastungsbetrag (§ 24a, § 39b Abs. 2 Satz 3 EStG)", () => {
  // BMF-Steuerrechner, bmf-altersentlastung.json: 6.000 €, StKl I, KRV 1, ALV 1, KVZ 2,9 %, PVZ 1; ohne den Betrag 1.289,33 €
  const OHNE = 1289_33;
  it.each([
    ["geboren 1960: seit 2025, nach der Zeile 2025 der Tabelle", "1960-05-17", 1268_58],
    ["64 Jahre am 31.12.2025: ab 2026", "1961-12-31", 1269_25],
    ["geboren am 1.1.1962, 64. Lebensjahr mit Ablauf des 31.12.2025 vollendet: ab 2026", "1962-01-01", 1269_25],
    ["geboren am 2.1.1962: 2026 noch nicht", "1962-01-02", OHNE],
    ["geboren am 1.1.1961: schon seit 2025", "1961-01-01", 1268_58],
    ["geboren vor 1941: höchste Zeile der Tabelle", "1939-06-01", 1227_00],
  ])("2026, %s", (_, geburtsdatum, erwartet) => {
    expect(rechne(eingabe(GGF, { geburtsdatum })).lohnsteuer).toBe(erwartet);
  });

  it("2025, geboren 1960: BMF 1.297,66 €, ein Jahr jünger ohne den Betrag 1.318,66 €", () => {
    expect(rechne(eingabe(GGF, { jahr: 2025, geburtsdatum: "1960-05-17" })).lohnsteuer).toBe(1297_66);
    expect(rechne(eingabe(GGF, { jahr: 2025, geburtsdatum: "1961-05-17" })).lohnsteuer).toBe(1318_66);
  });

  // 2027 gilt vorläufig der PAP 2026; seine Tabelle reicht bis 2058. BMF-Steuerrechner 2026 mit AJAHR 2027, Abruf vom 30.12.2026
  it.each([
    ["geboren am 2.1.1962: ab 2027, nach der Zeile 2027 der Tabelle (12,4 %, höchstens 589 €)", "1962-01-02", 1269_83],
    ["geboren am 1.1.1963: ab 2027", "1963-01-01", 1269_83],
    ["geboren am 2.1.1963: 2027 noch nicht", "1963-01-02", OHNE],
    ["geboren 1960: weiter nach der Zeile 2025", "1960-05-17", 1268_58],
  ])("2027 vorläufig nach dem PAP 2026, %s", (_, geburtsdatum, erwartet) => {
    const r = rechne(eingabe(GGF, { jahr: 2027, monat: 1, geburtsdatum }));
    expect(r.lohnsteuer).toBe(erwartet);
    expect(r.hinweise).toEqual([expect.stringMatching(/^Lohnsteuer vorläufig:/)]);
  });

  it("mindert nur die Steuern, nicht den bescheinigten Arbeitslohn (LStH 2026, Anhang 23 I: Bruttoarbeitslohn nicht um § 24a kürzen)", () => {
    const r = rechne(eingabe(GGF, { geburtsdatum: "1960-05-17" }));
    expect(r).toMatchObject({ brutto: 6000_00, steuerBrutto: 6000_00, kirchensteuer: 114_17 }); // 9 % von 1.268,58 € = 114,1722 €
    expect(r.netto).toBe(6000_00 - 1268_58 - 114_17);
  });

  it("gilt auch für den Sachbezug Dienstwagen: 5.500 € und 500 € rechnen wie 6.000 €", () => {
    const wagen = { ...GGF, monatsgehalt: 5500_00, dienstwagen: WAGEN };
    expect(rechne(eingabe(wagen, { geburtsdatum: "1960-05-17" })).lohnsteuer).toBe(1268_58);
  });

  it("nicht beim Minijob mit Pauschsteuer (R 39b.4 Abs. 2 Satz 4 LStR)", () => {
    expect(rechne(eingabe(MINIJOB, { geburtsdatum: "1960-05-17" }))).toEqual(rechne(eingabe(MINIJOB)));
  });
});

describe("Dienstwagen als Sachbezug (#2293)", () => {
  const bezug = (bezeichnung: string, betrag: number) => ({
    bezeichnung,
    betrag,
    laufend: true,
    steuerpflichtig: true,
    pauschalBesteuert: false,
    svPflichtig: false,
    gesamtbrutto: true,
  });
  const wagen = (bezeichnung: string, betrag: number) => ({ ...bezug(bezeichnung, betrag), sachbezug: "kfz" });

  it("1 % des Listenpreises steht im Gesamtbrutto und im Steuer-Brutto und geht vom Netto ab", () => {
    // 5.500 € Barlohn + 1 % von 50.000 € = 6.000 € Arbeitslohn: Lohnsteuer und Kirchensteuer wie im BMF-Fall für 6.000 € oben
    const r = rechne(eingabe({ ...GGF, monatsgehalt: 5500_00, dienstwagen: WAGEN }));
    expect(r).toMatchObject({ brutto: 6000_00, steuerBrutto: 6000_00, svBrutto: 0, sachbezugKfz: 500_00 });
    expect([r.lohnsteuer, r.soli, r.kirchensteuer]).toEqual([1289_33, 0, 116_03]);
    expect(r.netto).toBe(6000_00 - 1289_33 - 116_03);
    expect(r.auszahlung).toBe(r.netto - 500_00);
    expect(r.bestandteile).toEqual([bezug("Geschäftsführergehalt", 5500_00), wagen("Dienstwagen, private Nutzung (1 %)", 500_00)]);
  });

  it("mit Fahrten zur ersten Tätigkeitsstätte kommen 0,03 % je Entfernungskilometer hinzu", () => {
    // 45.050 € → 45.000 €: 1 % = 450 €, 0,03 % × 20 km = 270 €. 8.280 € + 720 € = 9.000 €, BMF-Fall für 9.000 € oben
    const r = rechne(
      eingabe({
        ...GGF,
        monatsgehalt: 8280_00,
        konfession: null,
        kv: { art: "gesetzlich", zusatzbeitrag: 250 },
        pflege: { kinderlosenzuschlag: false, kinderUnter25: 0 },
        dienstwagen: { ...WAGEN, listenpreis: 45_050_00, entfernungKm: 20 },
      }),
    );
    expect(r).toMatchObject({ brutto: 9000_00, steuerBrutto: 9000_00, sachbezugKfz: 720_00 });
    expect([r.lohnsteuer, r.soli, r.kirchensteuer]).toEqual([2562_33, 103_11, 0]);
    expect(r.auszahlung).toBe(9000_00 - 2562_33 - 103_11 - 720_00);
    expect(r.bestandteile.slice(1)).toEqual([
      wagen("Dienstwagen, private Nutzung (1 %)", 450_00),
      wagen("Dienstwagen, Fahrten zur ersten Tätigkeitsstätte (0,03 % je km, 20 km)", 270_00),
    ]);
  });

  it("Beispiel aus #2293: 1.750 € und 25.000 € Listenpreis in Steuerklasse III, die Auszahlung bleibt 1.750 €", () => {
    const r = rechne(
      eingabe({
        ...GGF,
        monatsgehalt: 1750_00,
        steuerklasse: 3,
        konfession: null,
        kv: { art: "privat", basisbeitrag: 0, arbeitgeberzuschuss: 0 },
        dienstwagen: { ...WAGEN, listenpreis: 25_000_00 },
      }),
    );
    expect(r).toMatchObject({ steuerBrutto: 2000_00, lohnsteuer: 0, soli: 0, netto: 2000_00, sachbezugKfz: 250_00, auszahlung: 1750_00 });
  });

  it("das Entgelt des Monats ist der Barlohn, der Sachbezug kommt aus den Stammdaten hinzu", () => {
    const r = rechne(eingabe({ ...GGF, dienstwagen: WAGEN }, { entgelt: 5500_00 }));
    expect(r).toMatchObject({ brutto: 6000_00, sachbezugKfz: 500_00 });
  });

  it("angefangene Monate zählen voll, Monate davor und danach nicht", () => {
    const wagen = { ...WAGEN, ab: "2026-10-15", bis: "2026-11-02" };
    const jeMonat = [9, 10, 11, 12].map((monat) => rechne(eingabe({ ...GGF, dienstwagen: wagen }, { monat })).sachbezugKfz);
    expect(jeMonat).toEqual([0, 500_00, 500_00, 0]);
  });

  it("ohne Dienstwagen im Monat bleibt es beim Gehalt, auch mit einem früheren Elektroauto", () => {
    const frueher = { ...WAGEN, antrieb: "elektro" as const, bis: "2026-09-30" };
    for (const dienstwagen of [null, frueher]) {
      const r = rechne(eingabe({ ...GGF, dienstwagen }));
      expect(r).toMatchObject({ brutto: 6000_00, sachbezugKfz: 0, auszahlung: r.netto });
      expect(r.bestandteile).toHaveLength(1);
    }
  });

  it("lehnt eine negative Auszahlung mit dem Grund ab", () => {
    // 500 € Barlohn, 1 % von 500.000 € = 5.000 € Sachbezug: Die Steuer auf 5.500 € übersteigt den Barlohn
    const r = lohnabrechnung(eingabe({ ...GGF, monatsgehalt: 500_00, dienstwagen: { ...WAGEN, listenpreis: 500_000_00 } }));
    expect(r).toMatchObject({ ok: false, grund: "nicht-unterstuetzt", meldung: expect.stringContaining("negativer Auszahlung") });
  });
});

describe("Stufe B: Minijob mit Pauschsteuer", () => {
  it("keine Lohnsteuer; Pauschsteuer, Pauschalen und Umlagen trägt der Arbeitgeber, der Beschäftigte 3,6 % RV", () => {
    // Werte wie im Test der Minijob-Zentrale in sozialversicherung.test.ts: 603 € → AN 21,71 €, AG 187,95 €
    const r = rechne(eingabe(MINIJOB));
    expect([r.lohnsteuer, r.soli, r.kirchensteuer]).toEqual([0, 0, 0]);
    expect(r.sv.arbeitnehmer).toBe(21_71);
    expect(r.sv.arbeitgeber).toBe(187_95);
    expect(r.sv.pauschsteuer).toBe(12_06);
    expect(r.netto).toBe(603_00 - 21_71);
    expect(r).toMatchObject({ stufe: "B", steuerBrutto: 0, pauschalBrutto: 603_00, svBrutto: 603_00, svTage: 30 });
    expect(r.bestandteile[0]).toMatchObject({ steuerpflichtig: false, pauschalBesteuert: true, svPflichtig: true });
  });

  it("ohne Teilnahme am U1-Verfahren keine U1", () => {
    expect(rechne(eingabe({ ...MINIJOB, umlagen: { u1: null, u2: 0 } })).sv.umlagen.u1).toBe(0);
  });

  it("über 603 € ist kein Minijob", () => {
    expect(lohnabrechnung(eingabe(MINIJOB, { entgelt: 700_00 }))).toMatchObject({ ok: false, grund: "ungueltig" });
  });

  it("Lohnsteuer nach ELStAM statt Pauschsteuer ist nicht unterstützt", () => {
    expect(lohnabrechnung(eingabe({ ...MINIJOB, minijob: { rvBefreit: false, pauschsteuer: false } }))).toMatchObject({
      ok: false,
      grund: "nicht-unterstuetzt",
    });
  });
});

describe("Fehlerwerte statt Rechnung", () => {
  it.each([
    ["Eintritt im Monat", { ...GGF, eintritt: "2026-10-15" }, "nicht-unterstuetzt"],
    ["Austritt im Monat", { ...GGF, austritt: "2026-10-15" }, "nicht-unterstuetzt"],
    ["Eintritt nach dem Monat", { ...GGF, eintritt: "2026-11-01" }, "ungueltig"],
    ["Austritt vor dem Monat", { ...GGF, austritt: "2026-09-30" }, "ungueltig"],
    ["Steuerklasse VI", { ...GGF, steuerklasse: 6 as const }, "nicht-unterstuetzt"],
    ["Faktorverfahren", { ...GGF, steuerklasse: 4 as const, faktor: 950 }, "nicht-unterstuetzt"],
    [
      "Zuschuss zur PKV des Geschäftsführers",
      { ...GGF, kv: { art: "privat" as const, basisbeitrag: 600_00, arbeitgeberzuschuss: 300_00 } },
      "nicht-unterstuetzt",
    ],
    ["Monatsgehalt in Euro", { ...GGF, monatsgehalt: 6000.5 }, "ungueltig"],
    ["kein Gehalt", { ...GGF, monatsgehalt: 0 }, "ungueltig"],
    ["Elektroauto als Dienstwagen", { ...GGF, dienstwagen: { ...WAGEN, antrieb: "elektro" as const } }, "nicht-unterstuetzt"],
    ["Plug-in-Hybrid als Dienstwagen", { ...GGF, dienstwagen: { ...WAGEN, antrieb: "hybrid" as const } }, "nicht-unterstuetzt"],
    ["Dienstwagen im Minijob", { ...MINIJOB, dienstwagen: WAGEN }, "nicht-unterstuetzt"],
    ["Listenpreis in Euro", { ...GGF, dienstwagen: { ...WAGEN, listenpreis: 50_000.5 } }, "ungueltig"],
    ["Dienstwagen ohne Listenpreis", { ...GGF, dienstwagen: { ...WAGEN, listenpreis: 0 } }, "ungueltig"],
    ["Listenpreis unter 100 €, abgerundet 0", { ...GGF, dienstwagen: { ...WAGEN, listenpreis: 99_99 } }, "ungueltig"],
    ["halbe Entfernungskilometer", { ...GGF, dienstwagen: { ...WAGEN, entfernungKm: 12.5 } }, "ungueltig"],
    ["negative Entfernungskilometer", { ...GGF, dienstwagen: { ...WAGEN, entfernungKm: -1 } }, "ungueltig"],
    ["Dienstwagen endet vor dem Beginn", { ...GGF, dienstwagen: { ...WAGEN, ab: "2026-05-01", bis: "2026-04-30" } }, "ungueltig"],
    ["Dienstwagen ohne Beginn", { ...GGF, dienstwagen: { ...WAGEN, ab: "" } }, "ungueltig"],
    ["Beginn des Dienstwagens nicht als JJJJ-MM-TT", { ...GGF, dienstwagen: { ...WAGEN, ab: "01.01.2024" } }, "ungueltig"],
    ["Ende des Dienstwagens nicht als JJJJ-MM-TT", { ...GGF, dienstwagen: { ...WAGEN, bis: "31.12.2026" } }, "ungueltig"],
  ])("%s", (_, stammdaten, grund) => {
    expect(lohnabrechnung(eingabe(stammdaten))).toMatchObject({ ok: false, grund });
  });

  it("Austritt am Monatsende ist ein ganzer Monat", () => {
    expect(lohnabrechnung(eingabe({ ...GGF, austritt: "2026-10-31" })).ok).toBe(true);
  });

  it("ein Jahr ohne PAP und Werte ist nicht hinterlegt", () => {
    expect(lohnabrechnung(eingabe(GGF, { jahr: 2031 }))).toMatchObject({ ok: false, grund: "nicht-hinterlegt" });
  });

  it("ungültiger Monat", () => {
    expect(lohnabrechnung(eingabe(GGF, { monat: 13 }))).toMatchObject({ ok: false, grund: "ungueltig" });
  });
});

describe("monatsgrenzen", () => {
  it("kennt Schaltjahre", () => {
    expect(monatsgrenzen(2028, 2)).toEqual({ erster: "2028-02-01", letzter: "2028-02-29" });
    expect(monatsgrenzen(2026, 12)).toEqual({ erster: "2026-12-01", letzter: "2026-12-31" });
  });
});

it("verweist für Stufe C auch mit abweichendem Monatsentgelt auf die externe Abrechnung", () => {
  for (const entgelt of [520_00, 1200_00, 4000_00]) {
    expect(lohnabrechnung(eingabe(ANGESTELLT, { entgelt }))).toMatchObject({
      ok: false,
      grund: "nicht-unterstuetzt",
      meldung: expect.stringContaining("extern"),
    });
  }
});
