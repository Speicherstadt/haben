import { describe, expect, it } from "vitest";
import { ericMeldungen, mitPruefgrund } from "./rueckgabepuffer.ts";

/** Aufbau nach EricBearbeiteVorgang.xsd im ERiC-Paket 45.2.6.0 (Dokumentation/API-Rueckgabe-Schemata) */
const puffer = (...texte: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?><EricBearbeiteVorgang xmlns="http://www.elster.de/EricXML/1.2/EricBearbeiteVorgang">${texte
    .map((text) => `<FehlerRegelpruefung><Nutzdatenticket>1</Nutzdatenticket><Text>${text}</Text></FehlerRegelpruefung>`)
    .join("")}</EricBearbeiteVorgang>`;

const STEUERFALL = "/Elster[1]/DatenTeil[1]/Nutzdatenblock[1]/Nutzdaten[1]/Anmeldungssteuern[1]/Steuerfall[1]";
const ALLGEMEIN = "Fehler während der Plausibilitätsprüfung, Datensatz nicht plausibel.";

describe("ericMeldungen", () => {
  it("liest die Meldungen von ERiC", () => {
    const xml = `<EricBearbeiteVorgang><FehlerRegelpruefung><Text>Element &lt;Foo&gt; unbekannt</Text></FehlerRegelpruefung>
      <FehlerRegelpruefung><Text>Element &lt;Foo&gt;   unbekannt</Text></FehlerRegelpruefung><Hinweis><Text>B &amp; C &#38;lt; &#220;</Text></Hinweis></EricBearbeiteVorgang>`;
    expect(ericMeldungen(xml)).toEqual(["Element <Foo> unbekannt", "B & C &lt; Ü"]);
  });
});

describe("mitPruefgrund", () => {
  it("ersetzt den allgemeinen Text durch den Grund und kürzt den Feldpfad auf den Namen", () => {
    // Text und Aufbau aus der Antwort von ERiC 45.2.6 auf eine falsche Prüfziffer der Steuernummer
    const xml = puffer(`Feld '$${STEUERFALL}/Umsatzsteuervoranmeldung[1]/Steuernummer[1]$': Sie haben eine ungültige Steuernummer angegeben.`);
    expect(mitPruefgrund(ALLGEMEIN, xml, "")).toBe("Feld „Steuernummer“: Sie haben eine ungültige Steuernummer angegeben.");
  });

  it("nennt alle Gründe, jeden einmal", () => {
    const xml = puffer("Bitte machen Sie Angaben im Feld '$PLZ$'.", "Das Erstellungsdatum ist ein Pflichtfeld.", "Bitte machen Sie Angaben im Feld '$PLZ$'.");
    expect(mitPruefgrund(ALLGEMEIN, xml, "")).toBe("Bitte machen Sie Angaben im Feld „PLZ“. Das Erstellungsdatum ist ein Pflichtfeld.");
  });

  it("schreibt Kennzahlen wie in Haben, auch ohne Anführungszeichen im Text von ERiC", () => {
    const xml = puffer(`Der Wert im Feld $/Elster[1]/Kz45[1]$ darf nicht höher sein als das Produkt aus dem Feld $Kz90$ mal 288 EUR.`);
    expect(mitPruefgrund(ALLGEMEIN, xml, "")).toBe("Der Wert im Feld Kz 45 darf nicht höher sein als das Produkt aus dem Feld Kz 90 mal 288 EUR.");
  });

  it("sagt bei wiederholten Abschnitten, der wievielte gemeint ist, auch beim ersten", () => {
    // Zwei Anteilseigner in der Körperschaftsteuererklärung; Fehlertext ungueltigeIDNummer der Jahresdokumentation E30 2025
    const anteilseigner = "<Einzel><E8122110>1</E8122110><Besitzdauer/></Einzel>";
    const gesendet = (anzahl: number) => `<Elster xmlns="e"><KSt1><AE>${anteilseigner.repeat(anzahl)}<Gesamt/></AE></KSt1></Elster>`;
    const xml = (nummer: number) => puffer(`Feld '$/Elster[1]/KSt1[1]/AE[1]/Einzel[${nummer}]/E8122110[1]$': Ungültige Identifikationsnummer.`);
    expect(mitPruefgrund(ALLGEMEIN, xml(1), gesendet(2))).toBe("Feld „E8122110 (Einzel 1)“: Ungültige Identifikationsnummer.");
    expect(mitPruefgrund(ALLGEMEIN, xml(2), gesendet(2))).toBe("Feld „E8122110 (Einzel 2)“: Ungültige Identifikationsnummer.");
    expect(mitPruefgrund(ALLGEMEIN, xml(1), gesendet(1))).toBe("Feld „E8122110“: Ungültige Identifikationsnummer.");
    // Index 0: ERiC kann nicht bestimmen, welcher gemeint ist (EricBearbeiteVorgang.xsd, FeldidentifikatorTyp)
    expect(mitPruefgrund(ALLGEMEIN, xml(0), gesendet(2))).toBe("Feld „E8122110“: Ungültige Identifikationsnummer.");
  });

  it("nennt Eintrag und Zeile im Vordruck, wenn ERiC sie neben dem Text angibt", () => {
    // So bei Datenarten ohne Kontexte wie der Zusammenfassenden Meldung: nur der Feldname, der Eintrag im Mehrfachzeilenindex
    const meldung = (eintrag: number, zeile = "") =>
      `<FehlerRegelpruefung><Nutzdatenticket>1</Nutzdatenticket><Feldidentifikator>betrag</Feldidentifikator><Mehrfachzeilenindex>${eintrag}</Mehrfachzeilenindex>${zeile}<Text>Bitte machen Sie Angaben im Feld '$betrag$'.</Text></FehlerRegelpruefung>`;
    const xml = (...meldungen: string[]) => `<EricBearbeiteVorgang>${meldungen.join("")}</EricBearbeiteVorgang>`;
    expect(mitPruefgrund(ALLGEMEIN, xml(meldung(3), meldung(7)), "")).toBe(
      "Bitte machen Sie Angaben im Feld „betrag“. (Eintrag 3) Bitte machen Sie Angaben im Feld „betrag“. (Eintrag 7)",
    );
    expect(mitPruefgrund(ALLGEMEIN, xml(meldung(1, "<VordruckZeilennummer>12a</VordruckZeilennummer>")), "")).toBe(
      "Bitte machen Sie Angaben im Feld „betrag“. (Zeile 12a im Vordruck)",
    );
  });

  it("lässt eingesetzte Werte ganz, auch mit Schrägstrich", () => {
    expect(mitPruefgrund(ALLGEMEIN, puffer("$DE123456789$: Die USt-IdNr. darf nicht mehr verwendet werden."), "")).toBe(
      "DE123456789: Die USt-IdNr. darf nicht mehr verwendet werden.",
    );
    expect(mitPruefgrund(ALLGEMEIN, puffer("Der Wert '$2025/2026$' ist kein Wirtschaftsjahr."), "")).toBe("Der Wert „2025/2026“ ist kein Wirtschaftsjahr.");
    expect(mitPruefgrund(ALLGEMEIN, puffer("Die Summe ($90.00$) + ($$) stimmt nicht."), "")).toBe("Die Summe (90.00) + () stimmt nicht.");
  });

  it("lässt den allgemeinen Text stehen, wenn ERiC keinen Grund nennt", () => {
    expect(mitPruefgrund(ALLGEMEIN, "", "")).toBe(ALLGEMEIN);
    expect(mitPruefgrund(ALLGEMEIN, puffer(""), "")).toBe(ALLGEMEIN);
    expect(mitPruefgrund(ALLGEMEIN, "<EricBearbeiteVorgang><Erfolg/></EricBearbeiteVorgang>", "")).toBe(ALLGEMEIN);
  });
});
