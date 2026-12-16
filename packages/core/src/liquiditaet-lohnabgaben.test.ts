import { describe, expect, it } from "vitest";
import type { LohnAnteil } from "./liquiditaet-lohn.ts";
import { lohnAbgabenPosten, type LohnAbgabenEingabe } from "./liquiditaet-lohnabgaben.ts";
import { MINIJOB_ZENTRALE } from "./sv-meldeportal/beitragsnachweis.ts";
import type { Einzugsstelle } from "./sv-meldeportal/typen.ts";

/*
 * Lohnsteuer und Beiträge in der Liquiditätsvorschau (#1381). Erwartete Termine von Hand aus dem Kalender:
 * - Lohnsteuer am 10. nach dem Zeitraum, am Wochenende der Montag danach (§ 41a Abs. 1 EStG, § 108 Abs. 3 AO): 10.01.2027
 *   ist ein Sonntag (→ 11.01.), 10.04.2027 ein Samstag (→ 12.04.), 10.12.2026 ein Donnerstag, 10.02.2027 ein Mittwoch.
 * - Beiträge am drittletzten Bankarbeitstag (§ 23 Abs. 1 SGB IV); die Termine 2026 stehen im TK-Beratungsblatt
 *   „Beitragsnachweis“ 07/2026, die 2027 in der Tabelle der AOK „Fälligkeit der Sozialversicherungsbeiträge 2027“ (Stand
 *   15.10.2026, https://www.aok.de/fk/tools/weitere-inhalte/beitraege-und-rechengroessen-der-sozialversicherung/faelligkeit-der-sozialversicherungsbeitraege/werte-2027/):
 *   28.10., 26.11., 28.12.2026; 27.01., 24.02., 25.03. (Karfreitag und Ostermontag), 26.05. (Fronleichnam in einigen
 *   Ländern), 27.10. (Reformationstag am Sonntag), 28.12.2027 (24. und 31.12. keine Bankarbeitstage).
 */

const TK: Einzugsstelle = { art: "krankenkasse", name: "TK", betriebsnummer: "15027365" };
const AOK: Einzugsstelle = { art: "krankenkasse", name: "AOK Bayern", betriebsnummer: "87880235" };

const anteil = (
  jahr: number,
  monat: number,
  herkunft: LohnAnteil["herkunft"],
  lohnsteuer: number,
  sozialversicherung: number,
  einzugsstelle: Einzugsstelle | null,
  zahltag?: string,
): LohnAnteil => ({ jahr, monat, betrag: 1000_00, herkunft, lohnsteuer, sozialversicherung, einzugsstelle, ...(zahltag ? { zahltag } : {}) });

/**
 * Heute Sonntag, 29.11.2026, 13 Wochen. Lohn am Monatsende; Max bei der TK, Mia im Minijob, ab Dezember Erika als
 * Gesellschafter-Geschäftsführerin ohne SV, im Januar Anna bei der AOK. Oktober und November gebucht.
 */
const basis = (anders: Partial<LohnAbgabenEingabe> = {}): LohnAbgabenEingabe => ({
  heute: "2026-11-29",
  bis: "2027-02-27",
  bundesland: "BY",
  bankdatenAb: "2026-01-05",
  saldo: 0,
  saldoLohnsteuer: 500_00,
  saldoSozialversicherung: 2780_00,
  lstTurnus: { 2026: "monatlich", 2027: "monatlich" },
  laeufe: [
    { jahr: 2026, monat: 10, zahltag: "2026-10-30" },
    { jahr: 2026, monat: 11, zahltag: "2026-11-30" },
  ],
  anteile: [
    anteil(2026, 10, "gebucht", 500_00, 1600_00, TK, "2026-10-30"),
    anteil(2026, 10, "gebucht", 0, 180_00, MINIJOB_ZENTRALE, "2026-10-30"),
    anteil(2026, 11, "gebucht", 500_00, 1600_00, TK, "2026-11-30"),
    anteil(2026, 11, "gebucht", 0, 180_00, MINIJOB_ZENTRALE, "2026-11-30"),
    anteil(2026, 12, "gerechnet", 500_00, 1600_00, TK),
    anteil(2026, 12, "gerechnet", 0, 180_00, MINIJOB_ZENTRALE),
    anteil(2026, 12, "gerechnet", 1200_00, 0, null),
    anteil(2027, 1, "fortgeschrieben", 500_00, 1600_00, TK),
    anteil(2027, 1, "gerechnet", 300_00, 900_00, AOK),
  ],
  luecken: [],
  ...anders,
});

type Zeile = [datum: string, betrag: number, sicherheit: string, text: string, id: string, ueberfaellig: boolean];
const kurz = (r: ReturnType<typeof lohnAbgabenPosten>, art: "lohnsteuer" | "sozialversicherung"): Zeile[] =>
  r.posten.filter((p) => p.quelle.art === art).map((p) => [p.datum, p.betrag, p.sicherheit, p.text, p.quelle.id, p.ueberfaellig ?? false]);

describe("Lohnsteuer", () => {
  it("monatlich je Anmeldungszeitraum zur Frist, mit dem offenen Teil der gebuchten Monate, über den Jahreswechsel", () => {
    expect(kurz(lohnAbgabenPosten(basis()), "lohnsteuer")).toEqual([
      // Saldo 500 €: der November offen, der Oktober bezahlt
      ["2026-12-10", 500_00, "fest", "Lohnsteuer November 2026", "2026-11", false],
      // Dezember mit Zahltag 31.12.: Frist 10.01.2027 ist ein Sonntag; mit der Geschäftsführerin, die keine Beiträge hat
      ["2027-01-11", 1700_00, "erwartet", "Lohnsteuer Dezember 2026", "2026-12", false],
      // Zahltag 29.01.2027 (31. ist ein Sonntag); fortgeschrieben und gerechnet zusammen sind geschätzt
      ["2027-02-10", 800_00, "geschaetzt", "Lohnsteuer Januar 2027", "2027-01", false],
    ]);
  });

  it("vierteljährlich: das ganze Quartal an einem Termin, der schwächste Teil bestimmt die Sicherheit", () => {
    const r = lohnAbgabenPosten(basis({ saldoLohnsteuer: 1000_00, bis: "2027-04-30", lstTurnus: { 2026: "vierteljaehrlich", 2027: "vierteljaehrlich" } }));
    expect(kurz(r, "lohnsteuer")).toEqual([
      ["2027-01-11", 2700_00, "erwartet", "Lohnsteuer 4. Quartal 2026", "2026-Q4", false],
      // 10.04.2027 ist ein Samstag
      ["2027-04-12", 800_00, "geschaetzt", "Lohnsteuer 1. Quartal 2027", "2027-Q1", false],
    ]);
  });

  it("jährlich: das Kalenderjahr am 10. Januar, ohne Lohn des Folgejahres", () => {
    const r = lohnAbgabenPosten(basis({ saldoLohnsteuer: 1000_00, lstTurnus: { 2026: "jaehrlich", 2027: "monatlich" } }));
    expect(kurz(r, "lohnsteuer").map((z) => z.slice(0, 4))).toEqual([
      ["2027-01-11", 2700_00, "erwartet", "Lohnsteuer Kalenderjahr 2026"],
      ["2027-02-10", 800_00, "geschaetzt", "Lohnsteuer Januar 2027"],
    ]);
  });

  it("ordnet den Dezember mit Zahltag im Januar nach dem Zahltag in den Zeitraum des neuen Jahres mit dessen Turnus", () => {
    // Lohn am 10. des Folgemonats; der Dezember kommt am 08.01.2027 (10.01. ist ein Sonntag). 2026 jährlich, 2027 monatlich
    const r = lohnAbgabenPosten(
      basis({
        saldoLohnsteuer: 1000_00,
        lstTurnus: { 2026: "jaehrlich", 2027: "monatlich" },
        laeufe: [
          { jahr: 2026, monat: 10, zahltag: "2026-11-10" },
          { jahr: 2026, monat: 11, zahltag: "2026-12-10" },
        ],
        anteile: [
          anteil(2026, 10, "gebucht", 500_00, 0, null, "2026-11-10"),
          anteil(2026, 11, "gebucht", 500_00, 0, null, "2026-12-10"),
          anteil(2026, 12, "gerechnet", 400_00, 0, null),
        ],
      }),
    );
    expect(kurz(r, "lohnsteuer")).toEqual([
      ["2027-01-11", 1000_00, "fest", "Lohnsteuer Kalenderjahr 2026", "2026", false],
      ["2027-02-10", 400_00, "erwartet", "Lohnsteuer Januar 2027", "2027-01", false],
    ]);
  });

  it("nimmt für einen über das Monatsende vorgezogenen Zahltag den Zeitraum der Zahlung", () => {
    // Lohn zum 1. des Folgemonats; der Oktober ging am 30.10.2026, weil der 01.11. ein Sonntag ist: Lohnsteuer Oktober.
    // Der November kommt am 01.12.: Lohnsteuer Dezember
    const r = lohnAbgabenPosten(
      basis({
        heute: "2026-11-02",
        saldoLohnsteuer: 500_00,
        laeufe: [
          { jahr: 2026, monat: 9, zahltag: "2026-10-01" },
          { jahr: 2026, monat: 10, zahltag: "2026-10-30" },
        ],
        anteile: [
          anteil(2026, 9, "gebucht", 500_00, 0, null, "2026-10-01"),
          anteil(2026, 10, "entwurf", 600_00, 0, null, "2026-10-30"),
          anteil(2026, 11, "gerechnet", 600_00, 0, null),
        ],
      }),
    );
    expect(kurz(r, "lohnsteuer")).toEqual([
      ["2026-11-10", 1100_00, "erwartet", "Lohnsteuer Oktober 2026", "2026-10", false],
      ["2027-01-11", 600_00, "erwartet", "Lohnsteuer Dezember 2026", "2026-12", false],
    ]);
  });

  it("stellt den Rest des Saldos als früher offen heute, nur mit Bankdaten; überzahlt nichts", () => {
    const frueher: Zeile = ["2026-11-29", 500_00, "fest", "Lohnsteuer aus früheren Zeiträumen", "", true];
    expect(kurz(lohnAbgabenPosten(basis({ saldoLohnsteuer: 1500_00 })), "lohnsteuer")).toContainEqual(frueher);
    expect(kurz(lohnAbgabenPosten(basis({ saldoLohnsteuer: 1500_00, bankdatenAb: null })), "lohnsteuer")).not.toContainEqual(frueher);
    expect(kurz(lohnAbgabenPosten(basis({ saldoLohnsteuer: -100_00 })), "lohnsteuer").map((z) => z[3])).toEqual([
      "Lohnsteuer Dezember 2026",
      "Lohnsteuer Januar 2027",
    ]);
  });

  it("zählt eine gebuchte Frist vor heute überfällig nur nach dem ersten Bankumsatz, eine ungebuchte nie", () => {
    // Am 15.12.: Die Frist des Novembers (10.12.) ist vorbei
    const gebucht = basis({ heute: "2026-12-15" });
    expect(kurz(lohnAbgabenPosten(gebucht), "lohnsteuer")[0]).toEqual(["2026-12-10", 500_00, "fest", "Lohnsteuer November 2026", "2026-11", false]);
    expect(kurz(lohnAbgabenPosten({ ...gebucht, bankdatenAb: "2026-12-11" }), "lohnsteuer")[0]![3]).toBe("Lohnsteuer Dezember 2026");
    const entwurf = basis({
      heute: "2026-12-15",
      saldoLohnsteuer: 0,
      saldoSozialversicherung: 0,
      anteile: [anteil(2026, 11, "entwurf", 500_00, 0, null, "2026-11-30")],
    });
    expect(lohnAbgabenPosten(entwurf).posten).toEqual([]);
  });

  it("nimmt den Zahltag der Abrechnung, nicht den des Laufs, und ohne Turnus des Jahres monatlich", () => {
    // Der Dezember ist erst am 04.01.2027 gezahlt, der Lauf nannte den 30.12.: Die Anmeldung zählt nach der Abrechnung
    const r = lohnAbgabenPosten(
      basis({
        heute: "2026-12-15",
        saldoLohnsteuer: 400_00,
        lstTurnus: {},
        laeufe: [{ jahr: 2026, monat: 12, zahltag: "2026-12-30" }],
        anteile: [anteil(2026, 12, "gebucht", 400_00, 0, null, "2027-01-04")],
      }),
    );
    expect(kurz(r, "lohnsteuer")).toEqual([["2027-02-10", 400_00, "fest", "Lohnsteuer Januar 2027", "2027-01", false]]);
  });

  it("kennt ohne Lauf keinen Zahltag und damit keine Lohnsteuer, die Beiträge schon", () => {
    const r = lohnAbgabenPosten(basis({ laeufe: [], saldoLohnsteuer: 0, saldoSozialversicherung: 0 }));
    expect(kurz(r, "lohnsteuer")).toEqual([]);
    expect(kurz(r, "sozialversicherung").map((z) => z[0])).toContain("2026-12-28");
  });
});

describe("Beiträge zur Sozialversicherung", () => {
  it("je Monat und Einzugsstelle am drittletzten Bankarbeitstag, mit Kassennamen, ohne die Geschäftsführerin", () => {
    expect(kurz(lohnAbgabenPosten(basis()), "sozialversicherung")).toEqual([
      // Saldo 2.780 €: November ganz, vom Oktober 1.000 € (Max zuerst); beide Termine vorbei, also überfällig
      ["2026-10-28", 1000_00, "fest", "Sozialversicherung Oktober 2026 an TK", "2026-10", false],
      ["2026-11-26", 180_00, "fest", "Sozialversicherung November 2026 an Minijob-Zentrale", "2026-11", false],
      ["2026-11-26", 1600_00, "fest", "Sozialversicherung November 2026 an TK", "2026-11", false],
      // Fällig vor dem Zahltag am 31.12., gerechnet, solange keine Abrechnung da ist
      ["2026-12-28", 180_00, "erwartet", "Sozialversicherung Dezember 2026 an Minijob-Zentrale", "2026-12", false],
      ["2026-12-28", 1600_00, "erwartet", "Sozialversicherung Dezember 2026 an TK", "2026-12", false],
      ["2027-01-27", 900_00, "erwartet", "Sozialversicherung Januar 2027 an AOK Bayern", "2027-01", false],
      ["2027-01-27", 1600_00, "geschaetzt", "Sozialversicherung Januar 2027 an TK", "2027-01", false],
    ]);
  });

  it("fasst Beschäftigte derselben Kasse zusammen und trennt Kassen ohne Betriebsnummer nach dem Namen", () => {
    const ohneNummer = (name: string): Einzugsstelle => ({ art: "krankenkasse", name, betriebsnummer: "" });
    const r = lohnAbgabenPosten(
      basis({
        saldoSozialversicherung: 0,
        anteile: [
          anteil(2026, 12, "gerechnet", 0, 1000_00, TK),
          anteil(2026, 12, "entwurf", 0, 700_00, TK, "2026-12-31"),
          anteil(2026, 12, "gerechnet", 0, 300_00, ohneNummer("BKK Muster")),
          anteil(2026, 12, "gerechnet", 0, 200_00, ohneNummer("IKK Beispiel")),
        ],
      }),
    );
    expect(kurz(r, "sozialversicherung").map((z) => [z[1], z[3]])).toEqual([
      [300_00, "Sozialversicherung Dezember 2026 an BKK Muster"],
      [200_00, "Sozialversicherung Dezember 2026 an IKK Beispiel"],
      [1700_00, "Sozialversicherung Dezember 2026 an TK"],
    ]);
  });

  it("fasst nach der Betriebsnummer zusammen, auch bei anders geschriebenem Namen; ohne Namen „die Krankenkasse“", () => {
    const r = lohnAbgabenPosten(
      basis({
        saldoSozialversicherung: 0,
        anteile: [
          anteil(2026, 12, "gerechnet", 0, 1000_00, TK),
          anteil(2026, 12, "gerechnet", 0, 500_00, { ...TK, name: "Techniker Krankenkasse" }),
          anteil(2026, 12, "gerechnet", 0, 200_00, { art: "krankenkasse", name: "", betriebsnummer: "" }),
        ],
      }),
    );
    expect(kurz(r, "sozialversicherung").map((z) => [z[1], z[3]])).toEqual([
      [200_00, "Sozialversicherung Dezember 2026 an die Krankenkasse"],
      [1500_00, "Sozialversicherung Dezember 2026 an TK"],
    ]);
  });

  it("hat Termine über das Jahr wie die Tabelle der AOK, auch an Ostern, Fronleichnam, Reformationstag und Silvester", () => {
    const monate = [3, 5, 10, 12];
    const r = lohnAbgabenPosten(
      basis({
        heute: "2027-01-01",
        bis: "2027-12-31",
        saldoSozialversicherung: 0,
        anteile: monate.map((m) => anteil(2027, m, "fortgeschrieben", 0, 100_00, TK)),
      }),
    );
    expect(kurz(r, "sozialversicherung").map((z) => z[0])).toEqual(["2027-03-25", "2027-05-26", "2027-10-27", "2027-12-28"]);
  });

  it("rechnet den Saldo dem spätesten Termin zu, nicht dem spätesten Zahltag", () => {
    // Der Oktober ist erst am 30.11. nachgezahlt, der November schon am 27.11.: Offen sind die Beiträge des Novembers
    const r = lohnAbgabenPosten(
      basis({
        saldoSozialversicherung: 500_00,
        anteile: [anteil(2026, 10, "gebucht", 0, 500_00, TK, "2026-11-30"), anteil(2026, 11, "gebucht", 0, 500_00, TK, "2026-11-27")],
      }),
    );
    expect(kurz(r, "sozialversicherung")).toEqual([["2026-11-26", 500_00, "fest", "Sozialversicherung November 2026 an TK", "2026-11", false]]);
  });

  it("zeigt bei überzahltem Saldo keinen gebuchten Monat und den Rest nur mit Bankdaten", () => {
    expect(kurz(lohnAbgabenPosten(basis({ saldoSozialversicherung: -50_00 })), "sozialversicherung").map((z) => z[0])).toEqual([
      "2026-12-28",
      "2026-12-28",
      "2027-01-27",
      "2027-01-27",
    ]);
    const rest: Zeile = ["2026-11-29", 220_00, "fest", "Beiträge aus früheren Zeiträumen", "", true];
    expect(kurz(lohnAbgabenPosten(basis({ saldoSozialversicherung: 3780_00 })), "sozialversicherung")).toContainEqual(rest);
    const ohneBank = kurz(lohnAbgabenPosten(basis({ saldoSozialversicherung: 3780_00, bankdatenAb: null })), "sozialversicherung");
    expect(ohneBank.map((z) => z[0])).toEqual(["2026-12-28", "2026-12-28", "2027-01-27", "2027-01-27"]);
  });
});

describe("Hinweise", () => {
  it("nennt eine Lücke, wenn ein Termin der Abgaben im Horizont liegt, auch wenn der Zahltag danach kommt", () => {
    // Lohn am 10. des Folgemonats: Der Februar kommt am 10.03., nach dem Horizont; seine Beiträge am 24.02. davor
    const r = lohnAbgabenPosten(
      basis({
        laeufe: [{ jahr: 2026, monat: 10, zahltag: "2026-11-10" }],
        luecken: [
          { jahr: 2027, monat: 2, grund: "teilmonat" },
          { jahr: 2027, monat: 2, grund: "teilmonat" },
          // März: Beiträge am 25.03.2027, Lohnsteuer im April, beides nach dem Horizont
          { jahr: 2027, monat: 3, grund: "unbekannt" },
          // September: Zahltag 10.10., Lohnsteuer am 10.11., Beiträge am 28.09., alles vorbei
          { jahr: 2026, monat: 9, grund: "sonderzahlung" },
        ],
      }),
    );
    expect(r.hinweise).toEqual([
      "Eintritt oder Austritt im Februar 2027: Lohn, Lohnsteuer und Beiträge dieses Teilmonats kennt die Vorschau erst mit der Abrechnung.",
    ]);
  });

  it("nennt eine Lücke auch nur über die Frist der Lohnsteuer", () => {
    // Dezember ohne Beiträge im Horizont (heute 29.12., Termin 28.12.), Lohnsteuer am 11.01.2027
    const r = lohnAbgabenPosten(basis({ heute: "2026-12-29", luecken: [{ jahr: 2026, monat: 12, grund: "unbekannt" }] }));
    expect(r.hinweise).toHaveLength(1);
  });

  it("nennt die Lücke einer Geschäftsführerin ohne SV nicht allein über den Beitragstermin", () => {
    // Lohn am 10. des Folgemonats: Zahltag 10.03. und Lohnsteuer im April nach dem Horizont, der Beitragstermin 24.02. davor
    const r = lohnAbgabenPosten(
      basis({
        laeufe: [{ jahr: 2026, monat: 10, zahltag: "2026-11-10" }],
        luecken: [{ jahr: 2027, monat: 2, grund: "teilmonat", einzugsstelle: null }],
      }),
    );
    expect(r.hinweise).toEqual([]);
  });

  it("nennt die Lücke eines Minijobs nicht allein über die Frist der Lohnsteuer", () => {
    // Heute 01.12.: Zahltag 30.11. und Beiträge (26.11.) vorbei; die Frist der Lohnsteuer (10.12.) betrifft die Pauschsteuer nicht
    const r = lohnAbgabenPosten(basis({ heute: "2026-12-01", luecken: [{ jahr: 2026, monat: 11, grund: "teilmonat", einzugsstelle: MINIJOB_ZENTRALE }] }));
    expect(r.hinweise).toEqual([]);
  });
});
