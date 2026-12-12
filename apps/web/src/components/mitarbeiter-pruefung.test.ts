import { describe, expect, it } from "vitest";
import { auswerten, type MitarbeiterWerte, NEUER_MITARBEITER, type Texte, texte } from "./mitarbeiter-pruefung.ts";

const gut: MitarbeiterWerte = {
  ...NEUER_MITARBEITER,
  art: "beschaeftigt",
  vorname: "Lena",
  nachname: "Beispiel",
  geburtsdatum: "1990-05-12",
  eintritt: "2026-01-01",
  monatsgehalt: 300000,
};

const pruefen = (aenderung: Partial<MitarbeiterWerte> = {}, text: Partial<Texte> = {}) => {
  const w = { ...gut, ...aenderung };
  return auswerten(w, { ...texte(w), ...text });
};
const fehlerVon = (aenderung: Partial<MitarbeiterWerte>, text: Partial<Texte> = {}) =>
  Object.fromEntries(Object.entries(pruefen(aenderung, text).fehler).filter(([, f]) => f !== null));

// #1277: statt der ersten Beanstandung unter dem Formular je Feld eine Meldung, Grenzen wie `employeeSchema` des Servers
describe("Prüfung des Mitarbeiterformulars", () => {
  it("nimmt gültige Angaben an", () => {
    const { fehler, werte } = pruefen();
    expect(Object.values(fehler).every((f) => f === null)).toBe(true);
    expect(werte).toEqual(gut);
  });

  it("meldet jedes Pflichtfeld für sich", () => {
    expect(fehlerVon({ vorname: " ", nachname: "", geburtsdatum: "", eintritt: "", monatsgehalt: 0 })).toEqual({
      vorname: "Vorname fehlt.",
      nachname: "Nachname fehlt.",
      geburtsdatum: "Geburtsdatum fehlt.",
      eintritt: "Eintritt fehlt.",
      monatsgehalt: "Monatsgehalt brutto in Euro fehlt.",
    });
  });

  it("meldet einen ungültigen Betrag wie jedes Betragsfeld (#1242)", () => {
    expect(pruefen({}, { monatsgehalt: "viel" }).fehler.monatsgehalt).toBe("Monatsgehalt brutto in Euro ist kein gültiger Betrag.");
    expect(pruefen({}, { monatsgehalt: "3.000 Euro" }).fehler.monatsgehalt).toBe("Monatsgehalt brutto in Euro ist kein gültiger Betrag.");
    expect(pruefen({ krankenversicherung: "privat" }, { pkvZuschuss: "3€00" }).fehler.pkvZuschuss).toBe(
      "Zuschuss des Arbeitgebers im Monat in Euro ist kein gültiger Betrag.",
    );
  });

  it("Monatsgehalt über 0 bis 10.000.000,00 wie der Server", () => {
    const grenze = "Monatsgehalt brutto in Euro muss zwischen 0,01 und 10.000.000,00 liegen.";
    for (const monatsgehalt of ["0", "-100", "10.000.000,01"]) expect(pruefen({}, { monatsgehalt }).fehler.monatsgehalt, monatsgehalt).toBe(grenze);
    expect(pruefen({}, { monatsgehalt: "10.000.000,00" }).werte.monatsgehalt).toBe(10_000_000_00);
    expect(pruefen({}, { monatsgehalt: "3.000 €" }).werte.monatsgehalt).toBe(300000);
  });

  it("Beiträge der privaten Versicherung dürfen leer bleiben, nicht negativ, bis 10.000.000,00", () => {
    const privat = { krankenversicherung: "privat" as const };
    expect(pruefen(privat, { pkvBasisbeitrag: "", pkvZuschuss: "" }).werte).toMatchObject({ pkvBasisbeitrag: 0, pkvZuschuss: 0 });
    expect(pruefen(privat, { pkvBasisbeitrag: "-5" }).fehler.pkvBasisbeitrag).toBe(
      "Basisbeitrag im Monat in Euro muss zwischen 0,00 und 10.000.000,00 liegen.",
    );
    expect(pruefen(privat, { pkvZuschuss: "10.000.000,01" }).fehler.pkvZuschuss).not.toBeNull();
  });

  it("liest Zusatzbeitrag und Umlage wie jedes Prozentfeld, auch mit „%“ (#1222)", () => {
    const { werte } = pruefen({}, { zusatzbeitrag: "2,9 %", u2Satz: "0.24" });
    expect([werte.zusatzbeitrag, werte.u2Satz]).toEqual([290, 24]);
  });

  it("nennt bei einem ungültigen Satz die Grenze des Servers, nicht einen Betrag", () => {
    expect(pruefen({}, { zusatzbeitrag: "2,9 €" }).fehler.zusatzbeitrag).toBe("Zusatzbeitrag der Kasse in Prozent muss eine Zahl zwischen 0 und 100 sein.");
    expect(pruefen({}, { u2Satz: "100,01" }).fehler.u2Satz).toBe("Umlage U2 in Prozent muss eine Zahl zwischen 0 und 100 sein.");
    expect(pruefen({}, { u1Satz: "-1" }).fehler.u1Satz).toBe("Umlage U1 in Prozent muss eine Zahl zwischen 0 und 100 sein.");
    expect(pruefen({}, { zusatzbeitrag: "100" }).werte.zusatzbeitrag).toBe(10_000);
    expect(pruefen({}, { u1Satz: "" }).werte.u1Satz).toBeNull();
  });

  it("prüft nur Felder, die zu sehen sind; ausgeblendete behalten ihren Wert", () => {
    // Privat versichert: kein Zusatzbeitrag; Minijob: keine Umlagesätze und keine Krankenkasse
    const privat = pruefen({ krankenversicherung: "privat", zusatzbeitrag: 250 }, { zusatzbeitrag: "viel" });
    expect([privat.fehler.zusatzbeitrag, privat.werte.zusatzbeitrag]).toEqual([null, 250]);
    const minijob = pruefen({ art: "minijob", u2Satz: 24, u1Satz: 0 }, { u2Satz: "x", u1Satz: "x" });
    expect([minijob.fehler.u2Satz, minijob.fehler.u1Satz, minijob.werte.u2Satz, minijob.werte.u1Satz]).toEqual([null, null, 24, 0]);
    expect(fehlerVon({ art: "minijob", krankenkasseBetriebsnummer: "12" })).toEqual({});
    // Gesellschafter-Geschäftsführer ohne SV-Pflicht: keine Meldedaten
    expect(fehlerVon({ art: "ggf", personengruppe: "1", svNummer: "x" })).toEqual({});
  });

  it("Faktor nur in Steuerklasse IV, über 0 bis 1", () => {
    const meldung = "Faktor muss zwischen 0,001 und 1,000 liegen.";
    for (const faktor of ["0", "1,001", "0,9505", "x"]) expect(pruefen({ steuerklasse: 4 }, { faktor }).fehler.faktor, faktor).toBe(meldung);
    expect(pruefen({ steuerklasse: 4 }, { faktor: "0,95" }).werte.faktor).toBe(950);
    // In einer anderen Steuerklasse ist das Feld ausgeblendet, der Server nimmt dann nur 1,000 an
    const klasse1 = pruefen({ steuerklasse: 1, faktor: 950 }, { faktor: "x" });
    expect([klasse1.fehler.faktor, klasse1.werte.faktor]).toEqual([null, 1000]);
  });

  it("Kinderfreibeträge von 0 bis 20 in Schritten von 0,5", () => {
    const meldung = "Zahl der Kinderfreibeträge muss zwischen 0 und 20 liegen, in Schritten von 0,5.";
    for (const kinderfreibetraege of ["0,3", "20,5", "-1", "eins"])
      expect(pruefen({}, { kinderfreibetraege }).fehler.kinderfreibetraege, kinderfreibetraege).toBe(meldung);
    expect(pruefen({}, { kinderfreibetraege: "1,5" }).werte.kinderfreibetraege).toBe(1500);
    expect(pruefen({}, { kinderfreibetraege: "20" }).werte.kinderfreibetraege).toBe(20_000);
  });

  it("Kinder unter 25 als ganze Zahl bis 20, nicht zusammen mit dem Zuschlag für Kinderlose", () => {
    for (const kinderUnter25 of ["21", "2,5", "-1", "zwei"])
      expect(pruefen({}, { kinderUnter25 }).fehler.kinderUnter25, kinderUnter25).toBe("Zahl der Kinder unter 25 muss eine ganze Zahl zwischen 0 und 20 sein.");
    expect(pruefen({}, { kinderUnter25: "" }).werte.kinderUnter25).toBe(0);
    expect(pruefen({}, { kinderUnter25: " 3 " }).werte.kinderUnter25).toBe(3);
    expect(pruefen({ kinderlosenzuschlag: true }, { kinderUnter25: "1" }).fehler.kinderlosenzuschlag).toBe(
      "Mit Kindern unter 25 fällt kein Zuschlag für Kinderlose an.",
    );
    expect(pruefen({ kinderlosenzuschlag: true }, { kinderUnter25: "0" }).fehler.kinderlosenzuschlag).toBeNull();
  });

  it("Austritt nicht vor dem Eintritt", () => {
    expect(pruefen({ austritt: "2025-12-31" }).fehler.austritt).toBe("Austritt darf nicht vor dem Eintritt liegen.");
    expect(pruefen({ austritt: "2026-01-01" }).fehler.austritt).toBeNull();
    expect(pruefen({ austritt: "2025-12-31", eintritt: "" }).fehler.austritt).toBeNull();
  });

  it("Steuer-ID mit 11 Ziffern ohne führende 0 oder leer; die Prüfziffer prüft der Server", () => {
    const meldung = "Steuer-ID muss 11 Ziffern haben und darf nicht mit 0 beginnen.";
    for (const steuerId of ["12345", "01234567890", "860957427190", "8609574271x"]) expect(pruefen({ steuerId }).fehler.steuerId, steuerId).toBe(meldung);
    for (const steuerId of ["", " 86095742719 "]) expect(pruefen({ steuerId }).fehler.steuerId, steuerId).toBeNull();
  });

  it("IBAN mit Prüfziffer oder leer", () => {
    expect(pruefen({ iban: "DE89 3704 0044 0532 0130 01" }).fehler.iban).toBe("IBAN für die Auszahlung ist ungültig.");
    for (const iban of ["", "DE89 3704 0044 0532 0130 00", "de89370400440532013000"]) expect(pruefen({ iban }).fehler.iban, iban).toBeNull();
  });

  it("Schlüssel und Nummern der Sozialversicherung in der Form des Servers oder leer", () => {
    expect(
      fehlerVon({
        krankenkasseBetriebsnummer: "1234567",
        personengruppe: "10",
        beitragsgruppen: "11111",
        taetigkeitsschluessel: "51222000",
        svNummer: "65150301123",
      }),
    ).toEqual({
      krankenkasseBetriebsnummer: "Betriebsnummer der Krankenkasse muss 8 Ziffern haben.",
      personengruppe: "Personengruppe muss 3 Ziffern haben.",
      beitragsgruppen: "Beitragsgruppenschlüssel muss 4 Ziffern haben.",
      taetigkeitsschluessel: "Tätigkeitsschlüssel muss 9 Ziffern haben.",
      svNummer: "Versicherungsnummer muss 12 Stellen haben: 8 Ziffern, ein Buchstabe, 3 Ziffern.",
    });
    expect(
      fehlerVon({
        krankenkasseBetriebsnummer: "12345678",
        personengruppe: "101",
        beitragsgruppen: "1111",
        taetigkeitsschluessel: "512220000",
        svNummer: "65150301a123",
      }),
    ).toEqual({});
    expect(pruefen({ art: "minijob" }).fehler.personengruppe).toBeNull();
    expect(pruefen({ art: "minijob", personengruppe: "1" }).fehler.personengruppe).toBe("Personengruppe muss 3 Ziffern haben.");
  });
});
