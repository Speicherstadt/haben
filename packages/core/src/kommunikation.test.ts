import { describe, expect, it } from "vitest";
import {
  einvoiceAdressen,
  empfaengerFuer,
  empfaengerFuerBeleg,
  empfaengerStufe,
  type KommunikationEintrag,
  kommunikationAusText,
  kontaktwege,
} from "./kommunikation.ts";

const mail = (zweck: string, wert: string): KommunikationEintrag => ({ art: "email", zweck, wert });

describe("Empfänger nach Versandart", () => {
  const liste = [mail("allgemein", "info@k.de"), mail("buchhaltung", "bu@k.de"), mail("e-rechnung", "er@k.de")];

  it("schickt die Rechnung allein an das E-Rechnungs-Postfach", () => {
    expect(empfaengerFuer(liste, "rechnung")).toEqual(["er@k.de"]);
  });

  it("schickt die Mahnung an die Buchhaltung und ohne sie an Allgemein", () => {
    expect(empfaengerFuer(liste, "mahnung")).toEqual(["bu@k.de"]);
    expect(empfaengerFuer([mail("allgemein", "info@k.de")], "mahnung")).toEqual(["info@k.de"]);
  });

  it("nennt die Stufe samt Zweck für den Versanddialog", () => {
    expect(empfaengerStufe(liste, "rechnung")).toEqual({ zweck: "e-rechnung", adressen: ["er@k.de"] });
    expect(empfaengerStufe([mail("allgemein", "a@k.de")], "mahnung")).toEqual({ zweck: "allgemein", adressen: ["a@k.de"] });
    expect(empfaengerStufe([mail("e-rechnung", "er@k.de")], "angebot")).toBeNull();
  });

  it("schickt das Angebot an Angebote, nie an das E-Rechnungs-Postfach", () => {
    expect(empfaengerFuer(liste, "angebot")).toEqual(["info@k.de"]);
    expect(empfaengerFuer([mail("angebote", "a@k.de"), mail("allgemein", "info@k.de")], "angebot")).toEqual(["a@k.de"]);
    expect(empfaengerFuer([mail("e-rechnung", "er@k.de")], "angebot")).toEqual([]);
  });

  it("nimmt alle Adressen einer Stufe und keine Telefonnummer", () => {
    expect(empfaengerFuer([mail("allgemein", "a@k.de"), mail("allgemein", "b@k.de")], "rechnung")).toEqual(["a@k.de", "b@k.de"]);
    expect(empfaengerFuer([{ art: "telefon", zweck: "arbeit", wert: "0941 1" }], "rechnung")).toEqual([]);
  });
});

describe("Kontaktwege eines Kontakts", () => {
  it("nimmt die Liste; ohne sie leitet Haben sie aus den Texten ab, wie bei einem Umzug vor #912", () => {
    expect(kontaktwege({ kommunikation: [mail("buchhaltung", "b@k.de")], email: "a@k.de" })).toEqual([mail("buchhaltung", "b@k.de")]);
    expect(kontaktwege({ kommunikation: [], email: "a@k.de, b@k.de", telefon: "0170 1" })).toEqual([
      mail("allgemein", "a@k.de"),
      mail("allgemein", "b@k.de"),
      { art: "telefon", zweck: "arbeit", wert: "0170 1" },
    ]);
    expect(kontaktwege({})).toEqual([]);
  });
});

describe("Empfänger am Beleg", () => {
  it("nimmt die Stufe und stellt eine Adresse vom Beleg voran, die der Kontakt nicht mehr führt", () => {
    expect(empfaengerFuerBeleg([mail("allgemein", "a@k.de")], "rechnung", "alt@k.de")).toEqual({ adressen: ["alt@k.de", "a@k.de"], vomBeleg: false });
    expect(empfaengerFuerBeleg([mail("allgemein", "a@k.de")], "rechnung", "a@k.de")).toEqual({ adressen: ["a@k.de"], vomBeleg: false });
  });

  it("schickt ein Angebot nicht an das E-Rechnungs-Postfach, auch wenn es die einzige Adresse ist", () => {
    expect(empfaengerFuerBeleg([mail("e-rechnung", "er@k.de")], "angebot", "er@k.de")).toEqual({ adressen: [], vomBeleg: false });
    expect(empfaengerFuerBeleg([], "angebot", "beleg@k.de")).toEqual({ adressen: ["beleg@k.de"], vomBeleg: true });
  });

  it("nimmt für Rechnung und Mahnung die Adresse auf dem Beleg, auch wenn ihr Zweck nicht passt", () => {
    expect(empfaengerFuerBeleg([mail("mahnungen", "m@k.de")], "rechnung", "m@k.de")).toEqual({ adressen: ["m@k.de"], vomBeleg: false });
    expect(empfaengerFuerBeleg([mail("e-rechnung", "er@k.de")], "mahnung", "er@k.de")).toEqual({ adressen: ["er@k.de"], vomBeleg: false });
    expect(empfaengerFuerBeleg([], "rechnung", "")).toEqual({ adressen: [], vomBeleg: false });
  });
});

describe("Adressen der E-Rechnung", () => {
  it("nimmt für BT-49 das E-Rechnungs-Postfach und für BT-58 die Buchhaltung", () => {
    expect(einvoiceAdressen([mail("allgemein", "info@k.de"), mail("buchhaltung", "bu@k.de"), mail("e-rechnung", "er@k.de")])).toEqual({
      bt49: "er@k.de",
      bt58: "bu@k.de",
    });
  });

  it("nimmt ohne E-Rechnungs-Postfach die erste Adresse für BT-49, wie bisher", () => {
    expect(einvoiceAdressen([mail("allgemein", "a@k.de"), mail("buchhaltung", "b@k.de")])).toEqual({ bt49: "a@k.de", bt58: "b@k.de" });
  });

  it("nimmt ohne Buchhaltung die Allgemein-Adresse für BT-58 und leer ohne Adresse", () => {
    expect(einvoiceAdressen([mail("allgemein", "a@k.de")])).toEqual({ bt49: "a@k.de", bt58: "a@k.de" });
    expect(einvoiceAdressen([])).toEqual({ bt49: "", bt58: "" });
  });
});

describe("Kontaktwege aus den Textfeldern", () => {
  it("behält den Zweck einer bekannten Adresse, auch bei Groß- und Kleinschreibung, und setzt neue auf Allgemein", () => {
    expect(kommunikationAusText({ email: "neu@k.de, INFO@k.de" }, [mail("buchhaltung", "info@k.de")])).toEqual([
      mail("allgemein", "neu@k.de"),
      { art: "email", zweck: "buchhaltung", wert: "INFO@k.de" },
    ]);
  });

  it("ersetzt die erste Telefonnummer, behält Zweck und die weiteren Nummern", () => {
    expect(
      kommunikationAusText({ telefon: "+49  941 1" }, [
        { art: "telefon", zweck: "mobil", wert: "0170" },
        { art: "telefon", zweck: "fax", wert: "09" },
      ]),
    ).toEqual([
      { art: "telefon", zweck: "mobil", wert: "+49 941 1" },
      { art: "telefon", zweck: "fax", wert: "09" },
    ]);
  });

  it("lässt ein fehlendes Feld unverändert und entfernt die erste Nummer bei einem leeren", () => {
    const bisher: KommunikationEintrag[] = [
      mail("angebote", "a@k.de"),
      { art: "telefon", zweck: "mobil", wert: "0170" },
      { art: "webseite", zweck: "allgemein", wert: "www.k.de" },
    ];
    expect(kommunikationAusText({}, bisher)).toEqual(bisher);
    expect(kommunikationAusText({ telefon: "" }, bisher)).toEqual([mail("angebote", "a@k.de"), { art: "webseite", zweck: "allgemein", wert: "www.k.de" }]);
  });

  it("legt ohne bisherige Liste Allgemein für E-Mail und Arbeit für Telefon an", () => {
    expect(kommunikationAusText({ email: "a@k.de", telefon: "0941 1" })).toEqual([
      mail("allgemein", "a@k.de"),
      { art: "telefon", zweck: "arbeit", wert: "0941 1" },
    ]);
  });
});
