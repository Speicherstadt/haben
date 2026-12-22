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
      <FehlerRegelpruefung><Text>Element &lt;Foo&gt;   unbekannt</Text></FehlerRegelpruefung><Hinweis><Text>B &amp; C</Text></Hinweis></EricBearbeiteVorgang>`;
    expect(ericMeldungen(xml)).toEqual(["Element <Foo> unbekannt", "B & C"]);
  });
});

describe("mitPruefgrund", () => {
  it("ersetzt den allgemeinen Text durch den Grund und kürzt den Feldpfad auf den Namen", () => {
    // Text und Aufbau aus der Antwort von ERiC 45.2.6 auf eine falsche Prüfziffer der Steuernummer
    const xml = puffer(`Feld '$${STEUERFALL}/Umsatzsteuervoranmeldung[1]/Steuernummer[1]$': Sie haben eine ungültige Steuernummer angegeben.`);
    expect(mitPruefgrund(ALLGEMEIN, xml)).toBe("Feld „Steuernummer“: Sie haben eine ungültige Steuernummer angegeben.");
  });

  it("nennt alle Gründe, jeden einmal", () => {
    const xml = puffer("Bitte machen Sie Angaben im Feld '$PLZ$'.", "Das Erstellungsdatum ist ein Pflichtfeld.", "Bitte machen Sie Angaben im Feld '$PLZ$'.");
    expect(mitPruefgrund(ALLGEMEIN, xml)).toBe("Bitte machen Sie Angaben im Feld „PLZ“. Das Erstellungsdatum ist ein Pflichtfeld.");
  });

  it("schreibt Kennzahlen wie in Haben, auch ohne Anführungszeichen im Text von ERiC", () => {
    const xml = puffer(`Der Wert im Feld $/Elster[1]/Kz45[1]$ darf nicht höher sein als das Produkt aus dem Feld $Kz90$ mal 288 EUR.`);
    expect(mitPruefgrund(ALLGEMEIN, xml)).toBe("Der Wert im Feld Kz 45 darf nicht höher sein als das Produkt aus dem Feld Kz 90 mal 288 EUR.");
  });

  it("sagt bei wiederholten Abschnitten, der wievielte gemeint ist", () => {
    const xml = puffer("Das Feld '$/Elster[1]/ZMDO[1]/Meldezeile[3]/Betrag[1]$' darf nur einen ganzzahligen Wert enthalten.");
    expect(mitPruefgrund(ALLGEMEIN, xml)).toBe("Das Feld „Betrag (Meldezeile 3)“ darf nur einen ganzzahligen Wert enthalten.");
  });

  it("lässt eingesetzte Werte ganz, auch mit Schrägstrich", () => {
    expect(mitPruefgrund(ALLGEMEIN, puffer("$DE123456789$: Die USt-IdNr. darf nicht mehr verwendet werden."))).toBe(
      "DE123456789: Die USt-IdNr. darf nicht mehr verwendet werden.",
    );
    expect(mitPruefgrund(ALLGEMEIN, puffer("Der Wert '$2025/2026$' ist kein Wirtschaftsjahr."))).toBe("Der Wert „2025/2026“ ist kein Wirtschaftsjahr.");
  });

  it("lässt den allgemeinen Text stehen, wenn ERiC keinen Grund nennt", () => {
    expect(mitPruefgrund(ALLGEMEIN, "")).toBe(ALLGEMEIN);
    expect(mitPruefgrund(ALLGEMEIN, puffer(""))).toBe(ALLGEMEIN);
    expect(mitPruefgrund(ALLGEMEIN, "<EricBearbeiteVorgang><Erfolg/></EricBearbeiteVorgang>")).toBe(ALLGEMEIN);
  });
});
