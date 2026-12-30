import { describe, expect, it } from "vitest";
import { type OpenItem, suggestMatches } from "./matching.ts";
import { abweichenderEmpfaenger, kontaktMitEmpfaenger } from "./sammelkontakt.ts";
import { vomKundenGezahlt } from "./zahlungserinnerung.ts";

describe("Empfänger hinter einem Sammelkontakt (#4484)", () => {
  it("steht in Klammern hinter dem Kontakt", () => {
    expect(kontaktMitEmpfaenger("Webshop-Kunden", "Erika Muster")).toBe("Webshop-Kunden (Erika Muster)");
  });

  it.each([undefined, null, "", "  ", "Webshop-Kunden", " webshop-kunden "])("ändert nichts bei %j", (empfaenger) => {
    expect(kontaktMitEmpfaenger("Webshop-Kunden", empfaenger)).toBe("Webshop-Kunden");
    expect(abweichenderEmpfaenger("Webshop-Kunden", empfaenger)).toBeNull();
  });

  it("lässt Leerraum am Rand weg", () => {
    expect(abweichenderEmpfaenger("Webshop-Kunden", " Erika Muster ")).toBe("Erika Muster");
  });
});

describe("Namensvergleich beim Sammelkontakt", () => {
  const posten: OpenItem = {
    type: "invoice",
    id: "1",
    number: "WS-2001",
    date: "2026-03-01",
    open: 11900,
    partyName: "Webshop-Kunden",
    empfaenger: "Erika Muster",
    partyIbans: [],
  };
  const eingang = (counterpartyName: string) => ({
    id: "t",
    bookingDate: "2026-03-05",
    amount: 11900,
    purpose: "",
    counterpartyName,
    counterpartyIban: null,
  });

  it("zählt den Empfänger für „Name passt“, nicht den Kontakt", () => {
    expect(suggestMatches(eingang("Erika Muster"), [posten])[0]?.reasons).toContain("Name passt");
    expect(suggestMatches(eingang("Webshop Kunden"), [posten])[0]?.reasons ?? []).not.toContain("Name passt");
  });

  it("zählt den Empfänger vor der Mahnung", () => {
    expect(vomKundenGezahlt(eingang("MUSTER, ERIKA"), posten)).toBe(true);
    expect(vomKundenGezahlt(eingang("Webshop Kunden"), posten)).toBe(false);
  });
});
