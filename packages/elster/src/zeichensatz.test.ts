import { describe, expect, it } from "vitest";
import { buildBankverbindungXml } from "./bankverbindung.ts";
import { ebilanzKontensalden, ebilanzWerte, buildEbilanzXml, datenlieferant } from "./ebilanz/xbrl.ts";
import { estGewinnNutzdaten } from "./est-gewinn.ts";
import { buildEuerXml } from "./euer-erklaerung.ts";
import { buildGewStXml } from "./gewst.ts";
import { buildKapEStAXml } from "./kapesta.ts";
import { buildKstXml } from "./kst.ts";
import { buildLStBStornoXml, buildLStBXml } from "./lstb.ts";
import { LSTB_BASIS, LSTB_STORNO } from "./lstb.testdaten.ts";
import { splitStrasse } from "./nachricht.ts";
import { buildUstErklaerungXml } from "./ust-erklaerung.ts";
import { buildUstvaXml } from "./xml.ts";
import { ungueltigesZeichen, zeichenErsetzen } from "./zeichensatz.ts";
import { buildZmXml } from "./zm.ts";

/*
 * Jede Datenart schreibt Namen und andere Freitexte im Zeichensatz von ELSTER. Quelle: „Einheitliche
 * Elster-Datenschnittstelle XML“ (ERiC-Dokumentation 45.2.6.0), Kap. 2.2, für Header und Nutzdaten aller Verfahren; dazu
 * Blatt „Zeichensatz“ der Jahresdokumentationen (ZMDO 2, E10, E20, E30, E50, E77, KapEStA, AenderungBankverbindung,
 * Bilanz 6.9 und 6.10).
 */

// „ü“ als Buchstabe und Trema (U+0308), wie macOS es beim Kopieren oft liefert
const firma = { name: "Mu\u0308ller · Söhne – „Nord“ …", strasse: "Straße des 17. Juni’s 12–14", plz: "10115", ort: "Berlin–Mitte" };
const NAME = "Müller - Söhne - &quot;Nord&quot; ...";
const STRASSE = "Straße des 17. Juni&apos;s";
const ORT = "Berlin-Mitte";

const kopf = { herstellerId: "74931", produktVersion: "0.1.0", test: true };
const erklaerung = { ...kopf, year: 2025, steuernummer13: "2893081508152", bundesland: "BW", absender: firma };

const tag = (xml: string, name: string) => new RegExp(`<${name}(?: [^>]*)?>([^<]*)</${name}>`).exec(xml)?.[1];

const zm = (anschrift = firma) =>
  buildZmXml({
    ...kopf,
    period: { year: 2025, month: 43 },
    ustId: "DE123456788",
    anschrift,
    zeilen: [{ ustId: "ATU12345678", art: "S", betrag: 150_099 }],
    berichtigt: false,
  });

const ust = (absender = firma) =>
  buildUstErklaerungXml({
    ...erklaerung,
    absender,
    versteuerung: "ist",
    figures: { base19: 10_000_000, tax19: 1_900_000, base7: 0, tax7: 0, vorsteuer: 0, vorauszahlungen: 0 },
  });

const euer = (bezeichnung = "Regal „Nord“ – links") =>
  buildEuerXml({
    ...erklaerung,
    allgemein: { artDesBetriebs: "Design – Beratung", einkunftsart: "gewerbe" },
    figures: { steuerpflichtig: 100_000 },
    anlagen: (["andere", "sammelposten"] as const).map((gruppe) => ({
      gruppe,
      bezeichnung,
      anschaffung: "2025-02-01",
      anschaffungskosten: 90_000,
      buchwertBeginn: 90_000,
      afa: 18_000,
      abgang: 0,
      buchwertEnde: 72_000,
    })),
  });

const gewst = () =>
  buildGewStXml({
    ...erklaerung,
    rechtsform: "gbr",
    gegenstand: "Design – Beratung",
    betriebsstaette: { plz: firma.plz, ort: firma.ort },
    gewinn: 100_000,
    hinzurechnungen: { zinsen: 0, renten: 0, stilleGesellschafter: 0, beweglich: 0, elektro: 0, unbeweglich: 0, rechte: 0 },
    rechteBeschraenktStpfl: 0,
    verlustvortrag: 0,
  });

const kst = (absender = firma, sitz = firma.ort, art = "Miete – Büro") =>
  buildKstXml({
    ...erklaerung,
    absender,
    rechtsform: "gmbh",
    sitz,
    anteilseigner: [{ name: "Erika O’Connor", strasse: firma.strasse, plzOrt: "10115 Berlin–Mitte", beteiligung: 2_500_000, anteil: 10_000, geaendert: false }],
    jahresergebnis: 0,
    hinzurechnungen: { kst: 0, soli: 0, kapest: 0, gewst: 0, sonstige: 0 },
    verlustvortrag: 0,
    verlustruecktrag: 0,
    einlagekonto: 0,
    leistungen: [],
    eigenkapital: 0,
    nennkapital: 0,
    vertraege: [{ art, datum: "2025-01-01", partner: "Erika O’Connor", verguetung: 100_000 }],
  });

const ustva = (datenlieferant = firma) =>
  buildUstvaXml({
    ...kopf,
    period: { year: 2026, month: 3 },
    steuernummer13: "2893081508152",
    figures: { kz81: 100_000, kz86: 0, kz66: 0, kz83: 19_000 },
    datenlieferant,
  });

const kapesta = () =>
  buildKapEStAXml({
    ...kopf,
    steuernummer13: "2893081508152",
    bundesland: "BW",
    schuldner: firma,
    ertrag: 1_000_000,
    kapest: 250_000,
    soli: 13_750,
    kirchensteuer: [],
    beschluss: { datum: "2026-06-15", betrag: 1_000_000 },
  });

const lstbArbeitgeber = { ...LSTB_BASIS.arbeitgeber, ...firma, finanzamt: "Finanzamt Berlin–Mitte" };
const lstb = () =>
  buildLStBXml({
    ...LSTB_BASIS,
    arbeitgeber: lstbArbeitgeber,
    arbeitnehmer: { ...LSTB_BASIS.arbeitnehmer, vorname: "Anna–Lena", nachname: "O’Connor", strasse: firma.strasse, ort: firma.ort },
  });

const bankverbindung = () =>
  buildBankverbindungXml({
    ...kopf,
    steuernummer13: "2893081508152",
    bundesland: "BW",
    person: { idnr: "86095742719", anrede: "Frau", vorname: "Anna–Lena", name: "O’Connor", geburtsdatum: "1980-03-15" },
    iban: "DE89370400440532013000",
  });

const ebilanz = (taxonomie: "6.9" | "6.10") => {
  const zuordnung = [
    { account: "1800", saldo: 3_500_000, position: "bs.ass.currAss.cashEquiv.bank" },
    { account: "2900", saldo: -2_500_000, position: "bs.eqLiab.equity.subscribed.corp" },
    // 6.9 schreibt den Kontennachweis nur mit Bilanz und GuV
    { account: "4400", saldo: -1_000_000, position: "is.netIncome.regular.operatingTC.grossTradingProfit.totalOutput.netSales.grossSales.generalRateVAT" },
  ];
  return buildEbilanzXml({
    ...kopf,
    year: taxonomie === "6.9" ? 2025 : 2027,
    taxonomie,
    steuernummer13: "5192050001265",
    firma,
    werte: ebilanzWerte(zuordnung, taxonomie),
    konten: ebilanzKontensalden(zuordnung, () => "Bank – Geschäftskonto", taxonomie),
    bvv: { eigenkapitalVorjahr: 0, ausschuettungen: 0, einlagen: 2_500_000 },
    anlagen: [],
    erstellt: "2028-03-01",
  });
};

describe("Zeichensatz: typografische Zeichen in Namen und Freitexten", () => {
  it.each<[string, () => string, Record<string, string>]>([
    ["ZMDO", zm, { name: NAME, strasse: STRASSE, hausnr: "12", hausnrzusatz: "-14", ort: ORT }],
    ["USt", ust, { AbsName: NAME, AbsStr: "Straße des 17. Juni&apos;s 12-14", AbsOrt: ORT, E3000901: NAME, E3001207: ORT }],
    [
      "EUER",
      euer,
      { AbsName: NAME, E6000016: NAME, E6000017: "Design - Beratung", E6007351: "Regal &quot;Nord&quot; - links", E6007381: "Regal &quot;Nord&quot; - links" },
    ],
    [
      "ESt (Felder für Mein ELSTER)",
      () => estGewinnNutzdaten(2025, { einkunftsart: "gewerbe", taetigkeit: "Design – Beratung", betrag: 100_000 }),
      { E0800301: "Design - Beratung" },
    ],
    ["GewSt", gewst, { AbsName: NAME, E4000101: NAME, E4000201: "Design - Beratung", E4001111: ORT }],
    [
      "KSt",
      kst,
      {
        AbsName: NAME,
        E8000101: NAME,
        E8000501: ORT,
        E8122101: "Erika O&apos;Connor",
        E8122103: "10115 Berlin-Mitte",
        E8123003: "Miete - Büro",
        E8123005: "Erika O&apos;Connor",
      },
    ],
    ["KapEStA", kapesta, { Name: NAME, Str: STRASSE, Hausnummer: "12", HNrZusatz: "-14", Ort: ORT }],
    [
      "LStB",
      lstb,
      {
        Name: "O&apos;Connor",
        Vorname: "Anna-Lena",
        ArbGName: NAME,
        ArbGFAName: "Finanzamt Berlin-Mitte",
        Str: STRASSE,
        Hausnummer: "12",
        HNrZusatz: "-14",
        Ort: ORT,
      },
    ],
    ["LStBStorno", () => buildLStBStornoXml({ ...LSTB_STORNO, arbeitgeber: lstbArbeitgeber }), { ArbGName: NAME }],
    ["AenderungBankverbindung", bankverbindung, { Vorname: "Anna-Lena", Name: "O&apos;Connor" }],
    ...(["6.9", "6.10"] as const).map((v): [string, () => string, Record<string, string>] => [
      `Bilanz ${v}`,
      () => ebilanz(v),
      {
        "de-gcd:genInfo.company.id.name": NAME,
        "de-gcd:genInfo.company.id.location.street": STRASSE,
        "de-gcd:genInfo.company.id.location.houseNo": "12-14",
        "de-gcd:genInfo.company.id.location.city": ORT,
        "de-gaap-ci:detailedInformation.accountbalances.accountDescription": "Bank - Geschäftskonto",
      },
    ]),
  ])("%s", (_datenart, bauen, felder) => {
    const xml = bauen();
    for (const [feld, wert] of Object.entries(felder)) expect(tag(xml, feld), feld).toBe(wert);
    expect(ungueltigesZeichen(xml)).toBeUndefined();
  });

  it("kürzt erst nach dem Ersetzen, „…“ wird drei Zeichen lang", () => {
    const lang = (max: number) => ({ ...firma, name: `${"x".repeat(max - 1)}…` });
    const gekuerzt = (max: number) => `${"x".repeat(max - 1)}.`;
    expect(zeichenErsetzen("ab…", 4)).toBe("ab..");
    expect(tag(zm(lang(100)), "name")).toBe(gekuerzt(100));
    expect(tag(ust(lang(45)), "AbsName")).toBe(gekuerzt(45));
    expect(tag(ust(lang(45)), "E3000901")).toBe(gekuerzt(45));
    expect(tag(kst(lang(103)), "E8000101")).toBe(gekuerzt(103));
    expect(tag(kst(firma, `${"x".repeat(23)}…`), "E8000501")).toBe(gekuerzt(24));
    expect(tag(euer(`${"x".repeat(99)}…`), "E6007351")).toBe(gekuerzt(100));
    expect(tag(euer(`${"x".repeat(99)}…`), "E6007381")).toBe(gekuerzt(100));
    expect(datenlieferant(lang(256))).toBe(gekuerzt(256));
    // Die Lohnsteuerbescheinigung kürzt nicht: 58 Zeichen und „…“ sind 61 und damit zu lang
    expect(() => buildLStBStornoXml({ ...LSTB_STORNO, arbeitgeber: { ...lstbArbeitgeber, name: `${"x".repeat(58)}…` } })).toThrow(/60/);
  });

  it("ZMDO: ersetzt auch in einer Straße ohne Hausnummer", () => {
    expect(tag(zm({ ...firma, strasse: "Am Markt – Haus „Nord“" }), "strasse")).toBe("Am Markt - Haus &quot;Nord&quot;");
  });

  it("kürzt auch Straße, Ort und Vertragsart erst nach dem Ersetzen", () => {
    const lang = (max: number) => `${"x".repeat(max - 1)}…`;
    const gekuerzt = (max: number) => `${"x".repeat(max - 1)}.`;
    const vorsatz = ust({ ...firma, strasse: lang(30), ort: lang(29) });
    expect(tag(vorsatz, "AbsStr")).toBe(gekuerzt(30));
    expect(tag(vorsatz, "AbsOrt")).toBe(gekuerzt(29));
    const meldung = zm({ ...firma, strasse: lang(30), ort: lang(30) });
    expect(tag(meldung, "strasse")).toBe(gekuerzt(30));
    expect(tag(meldung, "ort")).toBe(gekuerzt(30));
    expect(tag(kst(firma, firma.ort, lang(999)), "E8123003")).toBe(gekuerzt(999));
    const anmeldung = ustva({ ...firma, name: lang(45), strasse: lang(30), ort: lang(30) });
    expect(tag(anmeldung, "Name")).toBe(gekuerzt(45));
    expect(tag(anmeldung, "Strasse")).toBe(gekuerzt(30));
    expect(tag(anmeldung, "Ort")).toBe(gekuerzt(30));
  });

  // Jahresdokumentationen, Blatt „Formale Fehler“, nachfolgendesBlank: ein Feldwert darf nicht mit einem Leerzeichen enden
  it("lässt nach dem Kürzen kein Leerzeichen am Ende stehen", () => {
    const lang = { ...firma, name: "Ingenieurbüro für Softwareentwicklung Muster GmbH", strasse: "Bürgermeister-Schröder-Straße 12" };
    expect.soft(tag(ust(lang), "AbsName")).toBe("Ingenieurbüro für Softwareentwicklung Muster");
    expect.soft(tag(ust(lang), "E3000901")).toBe("Ingenieurbüro für Softwareentwicklung Muster");
    expect.soft(tag(ust(lang), "AbsStr")).toBe("Bürgermeister-Schröder-Straße");
    expect.soft(tag(ustva(lang), "Name")).toBe("Ingenieurbüro für Softwareentwicklung Muster");
    expect.soft(tag(zm({ ...firma, name: `${"x".repeat(99)} GmbH` }), "name")).toBe("x".repeat(99));
    expect.soft(tag(euer(`${"x".repeat(99)} links`), "E6007351")).toBe("x".repeat(99));
  });

  it("trennt einen Bereich von Hausnummern mit Halbgeviertstrich", () => {
    expect(splitStrasse("Hauptstraße 12–14")).toEqual({ strasse: "Hauptstraße", hausnummer: "12", zusatz: "-14" });
  });
});
