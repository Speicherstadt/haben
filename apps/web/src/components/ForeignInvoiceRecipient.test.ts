import { describe, expect, it } from "vitest";
import { empfaengerAngabe } from "./ForeignInvoiceRecipient.tsx";

/** Empfänger aus dem Formular beim Übernehmen auf einen Sammelkontakt (#4484) */
const buyerContact = { name: "Erika Muster", strasse: "Gartenweg 5", plz: "80331", ort: "München", land: "DE", email: "erika.muster@example.com" };
const pdf = { from: null, buyerContact };

describe("empfaengerAngabe", () => {
  it("übernimmt beim PDF die Angaben der REST-API samt Anschrift und E-Mail", () => {
    expect(empfaengerAngabe(pdf, "Erika Muster", true)).toEqual(buyerContact);
  });

  it("nimmt einen geänderten Namen ohne die Anschrift der Angaben", () => {
    expect(empfaengerAngabe(pdf, "Max Muster", true)).toEqual({ name: "Max Muster" });
  });

  it("sendet ohne Sammelkontakt, ohne Namen und bei einer E-Rechnung nichts", () => {
    expect(empfaengerAngabe(pdf, "Erika Muster", false)).toBeUndefined();
    expect(empfaengerAngabe(pdf, "  ", true)).toBeUndefined();
    expect(empfaengerAngabe({ from: "zugferd" as never, buyerContact }, "Erika Muster", true)).toBeUndefined();
  });
});
