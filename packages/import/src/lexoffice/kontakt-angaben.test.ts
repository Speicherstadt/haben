import { describe, expect, it } from "vitest";
import { mapLexContactDetails } from "./kontakt-angaben.ts";
import { lexContactSchema } from "./types.ts";
import { webContact } from "./web/convert.ts";
import { webContactSchema } from "./web/schema.ts";

const details = (contact: object) => mapLexContactDetails(lexContactSchema.parse({ id: "k", ...contact }));

// #4517, Felder nach developers.lexware.io (Contacts Endpoint); alle Werte erfunden
describe("mapLexContactDetails", () => {
  it("nimmt alle E-Mail-Adressen und Telefonnummern, jede einmal, Fax zuletzt", () => {
    const { ways } = details({
      emailAddresses: { other: ["Info@amt.example"], business: ["rechnung@amt.example"], office: ["info@amt.example"], private: [" "] },
      phoneNumbers: { fax: ["030 99"], other: ["030 3"], private: ["030 2"], mobile: ["0170 1"], office: ["030 1"], business: ["030 1"] },
    });
    expect(ways.map((w) => `${w.art} ${w.zweck} ${w.wert}`)).toEqual([
      "email allgemein rechnung@amt.example",
      "email allgemein info@amt.example",
      "telefon arbeit 030 1",
      "telefon mobil 0170 1",
      "telefon privat 030 2",
      "telefon arbeit 030 3",
      "telefon fax 030 99",
    ]);
  });

  it("liest Ansprechpartner, Leitweg-ID, unsere Lieferantennummer und die Notiz mit Steuernummer", () => {
    expect(
      details({
        company: {
          name: "Stadt Beispiel",
          taxNumber: "12/345/67890",
          contactPersons: [
            { salutation: "Frau", firstName: "Mia", lastName: "Muster", primary: true, emailAddress: "mia@amt.example", phoneNumber: "030 5" },
            {},
          ],
        },
        xRechnung: { buyerReference: "04011000-1234512345-35", vendorNumberAtCustomer: "70123456" },
        note: "Nur vormittags",
      }),
    ).toEqual({
      ways: [],
      persons: [{ name: "Mia Muster", email: "mia@amt.example", telefon: "030 5", primary: true }],
      leitwegId: "04011000-1234512345-35",
      kaeuferreferenz: "",
      unsereLieferantennummer: "70123456",
      note: "Nur vormittags\nSteuernummer: 12/345/67890",
    });
  });

  it("trennt eine Käuferreferenz ohne Form einer Leitweg-ID von der Leitweg-ID", () => {
    expect(details({ xRechnung: { buyerReference: "Einkauf 9" } })).toMatchObject({ leitwegId: "", kaeuferreferenz: "Einkauf 9", note: "" });
    expect(details({})).toEqual({ ways: [], persons: [], leitwegId: "", kaeuferreferenz: "", unsereLieferantennummer: "", note: "" });
  });

  it("Sicherung aus der Web-Oberfläche: Kontaktwege und Notiz; Listen mit unbekannter Form sind gekennzeichnet", () => {
    const contact = webContact(
      webContactSchema.parse({
        id: "w",
        name: "Musterbau GmbH",
        contactType: "COMPANY",
        taxNumber: "12/345/67890",
        note: "Hinterhof",
        phoneNumbers: [{ phoneNumberType: "MOBILE", number: "0170 1" }],
        contactPersons: [{ unbekannt: "x" }],
        bankAccounts: [],
      }),
    );
    expect(mapLexContactDetails(contact)).toMatchObject({ note: "Hinterhof\nSteuernummer: 12/345/67890", ways: [{ zweck: "mobil", wert: "0170 1" }] });
    expect(contact.unreadInBackup).toEqual(["personen"]);
  });
});
