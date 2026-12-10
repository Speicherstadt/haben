import { describe, expect, it } from "vitest";
import {
  abschnitteFuerFelder,
  anhaengeKurz,
  gesamtrabattKurz,
  planKurz,
  weitereAngabenKurz,
  weitereOffen,
  type WeitereWerte,
} from "./invoice-editor-abschnitte.ts";

const rechnung: WeitereWerte = {
  language: "de",
  currency: "EUR",
  exchangeRate: "",
  format: "zugferd",
  attachmentsInEInvoice: false,
  buyerOrderReference: "",
  sellerOrderReference: "",
  despatchAdviceReference: "",
  delivery: false,
  serviceFrom: "",
  serviceTo: "",
};

describe("Weitere Angaben im Rechnungs- und Angebotseditor: Überschrift", () => {
  it("nennt bei der Rechnung Sprache, Währung und Format", () => {
    expect(weitereAngabenKurz(rechnung)).toBe("Deutsch · EUR · ZUGFeRD");
    expect(weitereAngabenKurz({ ...rechnung, language: "en", format: "xrechnung-ubl" })).toBe("Englisch · EUR · XRechnung (UBL)");
    expect(weitereAngabenKurz({ ...rechnung, format: "xrechnung-cii" })).toBe("Deutsch · EUR · XRechnung (CII)");
  });

  it("lässt beim Angebot Währung und Format aus, die es dort nicht gibt", () => {
    expect(weitereAngabenKurz({ ...rechnung, currency: null, format: null })).toBe("Deutsch");
  });

  it("nennt bei Fremdwährung den Kurs, sofern gesetzt", () => {
    expect(weitereAngabenKurz({ ...rechnung, currency: "usd", exchangeRate: " 1,0812 " })).toBe("Deutsch · USD (Kurs 1,0812) · ZUGFeRD");
    expect(weitereAngabenKurz({ ...rechnung, currency: "USD" })).toBe("Deutsch · USD · ZUGFeRD");
    // Ein Kurs, den der Editor nicht liest, steht nicht in der Überschrift: Am Feld steht der Fehler
    expect(weitereAngabenKurz({ ...rechnung, currency: "USD", exchangeRate: "abc" })).toBe("Deutsch · USD · ZUGFeRD");
    expect(weitereAngabenKurz({ ...rechnung, currency: "USD", exchangeRate: "0" })).toBe("Deutsch · USD · ZUGFeRD");
    // Bei Euro gibt es keinen Kurs, auch wenn im Feld noch einer stünde
    expect(weitereAngabenKurz({ ...rechnung, exchangeRate: "1,08" })).toBe("Deutsch · EUR · ZUGFeRD");
  });

  it("nennt „Anhänge in die E-Rechnung“, wenn eingeschaltet, gleich nach dem Format", () => {
    expect(weitereAngabenKurz({ ...rechnung, attachmentsInEInvoice: true, buyerOrderReference: "4500012345" })).toBe(
      "Deutsch · EUR · ZUGFeRD · Anhänge in der E-Rechnung · Bestellnr. 4500012345",
    );
  });

  it("nennt Bestellnummer, Auftragsnummer, Lieferschein, Lieferanschrift und Leistungszeitraum, wenn sie gesetzt sind", () => {
    expect(
      weitereAngabenKurz({
        ...rechnung,
        buyerOrderReference: " 4500012345 ",
        sellerOrderReference: "AN-2026-001",
        despatchAdviceReference: "LS-9",
        delivery: true,
        serviceFrom: "2026-11-01",
        serviceTo: "2026-11-30",
      }),
    ).toBe(
      "Deutsch · EUR · ZUGFeRD · Bestellnr. 4500012345 · Auftragsnr. AN-2026-001 · Lieferschein LS-9 · Lieferanschrift · Leistung 01.11.2026 – 30.11.2026",
    );
  });

  it("nennt einen halben Leistungszeitraum und einen eintägigen", () => {
    expect(weitereAngabenKurz({ ...rechnung, serviceFrom: "2026-11-01" })).toContain("Leistung ab 01.11.2026");
    expect(weitereAngabenKurz({ ...rechnung, serviceTo: "2026-11-30" })).toContain("Leistung bis 30.11.2026");
    expect(weitereAngabenKurz({ ...rechnung, serviceFrom: "2026-11-05", serviceTo: "2026-11-05" })).toContain("Leistung 05.11.2026");
    expect(weitereAngabenKurz({ ...rechnung, serviceFrom: "2026-11-05", serviceTo: "2026-11-05" })).not.toContain("–");
  });

  it("lässt leere Angaben aus Leerzeichen aus", () => {
    expect(weitereAngabenKurz({ ...rechnung, buyerOrderReference: "   " })).toBe("Deutsch · EUR · ZUGFeRD");
  });
});

describe("Weitere Angaben im Editor: Anfangszustand", () => {
  it("steht offen, wenn der Leistungszeitraum gesetzt oder Pflicht ist, sonst zu", () => {
    expect(weitereOffen("", "", false)).toBe(false);
    expect(weitereOffen("2026-11-01", "", false)).toBe(true);
    expect(weitereOffen("", "2026-11-30", false)).toBe(true);
    expect(weitereOffen("", "", true)).toBe(true);
  });
});

describe("Überschriften der eigenen Abschnitte", () => {
  it("zählt die Teile des Zahlungsplans", () => {
    expect(planKurz(0)).toBe("");
    expect(planKurz(1)).toBe("1 Teil");
    expect(planKurz(3)).toBe("3 Teile");
  });

  it("zählt die Anhänge", () => {
    expect(anhaengeKurz(0)).toBe("");
    expect(anhaengeKurz(1)).toBe("1 Datei");
    expect(anhaengeKurz(2)).toBe("2 Dateien");
  });

  it("nennt den Gesamtrabatt als Prozentsatz oder Betrag, einen unlesbaren wie getippt", () => {
    expect(gesamtrabattKurz("")).toBe("");
    expect(gesamtrabattKurz("   ")).toBe("");
    expect(gesamtrabattKurz("5 %")).toBe("5 %");
    expect(gesamtrabattKurz("100")).toBe("100,00 €");
    expect(gesamtrabattKurz(" abc ")).toBe("abc");
  });
});

describe("Fehlerfeld → Abschnitt", () => {
  it("ordnet die Felder der Prüfung im Browser und die Pfade der Prüfung am Server dem Abschnitt zu", () => {
    for (const feld of [
      "serviceFrom",
      "serviceTo",
      "currency",
      "exchangeRate",
      "exchangeRateDate",
      "language",
      "format",
      "buyerOrderReference",
      "sellerOrderReference",
      "despatchAdviceReference",
      "deliveryAddress",
      "deliveryName",
      "deliveryStrasse",
      "deliveryPlz",
      "deliveryOrt",
      "deliveryGespeichert",
    ]) {
      expect(abschnitteFuerFelder([feld]), feld).toEqual([{ abschnitt: "weitere", feld }]);
    }
    for (const feld of ["plan", "paymentPlan", "paymentPlanInConfirmation"]) expect(abschnitteFuerFelder([feld]), feld).toEqual([{ abschnitt: "plan", feld }]);
    expect(abschnitteFuerFelder(["discount"])).toEqual([{ abschnitt: "rabatt", feld: "discount" }]);
  });

  it("lässt Felder offener Bereiche und unbekannte Felder aus", () => {
    expect(abschnitteFuerFelder(["issueDate", "contact", "term", "skonto", "tax", "validUntil", "kind", "pos-3-menge", "unbekannt"])).toEqual([]);
    expect(abschnitteFuerFelder([])).toEqual([]);
  });

  it("öffnet den Gesamtrabatt bei jedem `discount`, auch neben einer Positionsmeldung: lieber zu viel öffnen als einen Fehler verbergen", () => {
    // Der Server nennt die Pfadteile flach: `lines.0.discount` ergibt lines, 0, discount, genau wie ein Gesamtrabatt neben einer Position
    expect(abschnitteFuerFelder(["lines", "0", "discount"])).toEqual([{ abschnitt: "rabatt", feld: "discount" }]);
    expect(abschnitteFuerFelder(["lines", "discount"])).toEqual([{ abschnitt: "rabatt", feld: "discount" }]);
    expect(abschnitteFuerFelder(["discount"])).toHaveLength(1);
  });

  it("nennt je Abschnitt das erste Feld, in der Reihenfolge der Meldung", () => {
    expect(abschnitteFuerFelder(["discount", "serviceTo", "currency", "paymentPlan"])).toEqual([
      { abschnitt: "rabatt", feld: "discount" },
      { abschnitt: "weitere", feld: "serviceTo" },
      { abschnitt: "plan", feld: "paymentPlan" },
    ]);
  });
});
