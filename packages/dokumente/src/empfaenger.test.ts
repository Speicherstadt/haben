import { describe, expect, it } from "vitest";
import { kaeuferAusEmpfaenger } from "./empfaenger.ts";
import type { Buyer } from "./types.ts";

const empfaenger = { name: "Erika Muster", strasse: "Gartenweg 5", plz: "80331", ort: "München", email: "erika@example.com" };
const sammel: Buyer = {
  name: "Webshop-Kunden",
  adresszusatz: "Sammelkonto",
  strasse: "Am Markt 1",
  plz: "93047",
  ort: "Regensburg",
  land: "DE",
  email: "shop@example.com",
  kontaktEmail: "buchhaltung@example.com",
  ustId: "DE123456789",
  kundennummer: "K-1",
  anrede: "Frau",
  ansprechpartner: { name: "Max" },
  empfaenger,
};
const beleg = { format: "zugferd" as const, currency: "EUR", gross: 100_000, taxTreatment: "regulaer" as const };

describe("kaeuferAusEmpfaenger (#4486)", () => {
  it("nennt Name und Anschrift des Empfängers, ohne Angaben des Sammelkontakts zu mischen", () => {
    expect(kaeuferAusEmpfaenger(sammel, beleg, "DE")).toEqual({
      name: "Erika Muster",
      strasse: "Gartenweg 5",
      plz: "80331",
      ort: "München",
      land: "DE",
      email: "erika@example.com",
      kundennummer: "K-1",
      empfaenger,
    });
  });

  it("nimmt ohne E-Mail des Empfängers die des Sammelkontakts", () => {
    const { email: _email, ...ohne } = empfaenger;
    expect(kaeuferAusEmpfaenger({ ...sammel, empfaenger: ohne }, beleg, "DE")?.email).toBe("shop@example.com");
  });

  it.each([
    ["ohne Empfänger", undefined, {}],
    ["nur Name über 250 €", { name: "Erika Muster" }, {}],
    ["unbekannter Ländercode", { ...empfaenger, land: "Deutschland" }, {}],
    ["Reverse Charge braucht die USt-IdNr.", { ...empfaenger, land: "AT" }, { taxTreatment: "reverse_charge" as const }],
    ["Ausfuhr an eine Anschrift in der EU", { ...empfaenger, land: "AT" }, { taxTreatment: "ausfuhr" as const }],
  ])("bleibt beim Sammelkontakt: %s", (_fall, anders, mehr) => {
    expect(kaeuferAusEmpfaenger({ ...sammel, empfaenger: anders }, { ...beleg, ...mehr }, "DE")).toBeNull();
  });

  it.each([
    ["Zeichen ohne Glyphe im Namen", { ...empfaenger, name: "Erika \uFFFF" }],
    ["Schrift, die nur Systemschriften setzen", { ...empfaenger, name: "张伟" }],
    ["Emoji in der Straße", { ...empfaenger, strasse: "Gartenweg 5 😀" }],
  ])("bleibt beim Sammelkontakt, damit das PDF/A entsteht: %s", (_fall, anders) => {
    expect(kaeuferAusEmpfaenger({ ...sammel, empfaenger: anders }, beleg, "DE")).toBeNull();
  });

  it("genügt bei der Kleinbetragsrechnung der Name (§ 33 UStDV), auch beim Storno", () => {
    const kaeufer = kaeuferAusEmpfaenger({ ...sammel, empfaenger: { name: "Erika Muster" } }, { ...beleg, gross: -25_000 }, "DE");
    expect(kaeufer).toMatchObject({ name: "Erika Muster", strasse: "", plz: "", ort: "" });
    expect(kaeuferAusEmpfaenger({ ...sammel, empfaenger: { name: "Erika Muster" } }, { ...beleg, gross: 25_001 }, "DE")).toBeNull();
  });
});
