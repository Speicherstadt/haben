import { describe, expect, it } from "vitest";
import { anbieterAufzaehlung, nachgeholtText, zugangGueltigBisText } from "./zahlungsdienstleister-text.ts";

describe("Texte der Karte Zahlungsdienstleister", () => {
  it("zählt die Anbieter auf, auch ab drei", () => {
    expect(anbieterAufzaehlung(["Stripe"])).toBe("Stripe");
    expect(anbieterAufzaehlung(["Stripe", "PayPal"])).toBe("Stripe und PayPal");
    expect(anbieterAufzaehlung(["Stripe", "PayPal", "Mollie"])).toBe("Stripe, PayPal und Mollie");
  });

  it("nennt den Ablauf als Tag in Deutschland, nicht in UTC", () => {
    expect(zugangGueltigBisText(new Date("2027-03-31T23:30:00Z"))).toBe(" Der Zugang gilt bis 01.04.2027.");
  });

  it("nennt nach dem Nachholen, wie viele Bankgutschriften dazukamen und wie viele schon da waren (#2504)", () => {
    expect(nachgeholtText({ uebernommen: 3, vorhanden: 0, meldungen: [] })).toBe("3 Bankgutschriften übernommen.");
    expect(nachgeholtText({ uebernommen: 1, vorhanden: 1, meldungen: [] })).toBe("1 Bankgutschrift übernommen. Eine stand schon im Konto.");
    expect(nachgeholtText({ uebernommen: 0, vorhanden: 2, meldungen: ["Eine Meldung."] })).toBe(
      "Keine neuen Bankgutschriften gefunden. 2 standen schon im Konto. Eine Meldung.",
    );
  });
});
