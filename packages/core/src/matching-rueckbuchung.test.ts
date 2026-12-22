import { describe, expect, it } from "vitest";
import { type Abgang, kannZurueckholen, type MatchTransaction, type OpenItem, zurueckgeholteZahlungen } from "./matching.ts";

const IBAN = "DE02100100100006820101";

const rechnung = (over: Partial<OpenItem> = {}): OpenItem => ({
  type: "invoice",
  id: "r31",
  number: "RE-2026-0031",
  date: "2026-10-01",
  open: 59_500,
  partyName: "Nordwerk Software GmbH",
  partyIbans: [],
  ...over,
});

const eingang = (over: Partial<MatchTransaction> = {}): MatchTransaction => ({
  bookingDate: "2026-10-06",
  amount: 59_500,
  counterpartyName: "Erika Beispiel",
  counterpartyIban: IBAN,
  purpose: "Rechnung RE-2026-0031",
  ...over,
});

/** Ohne Angabe ein Abgang der Bank am Tag danach, der weder Rechnung noch Zahler nennt */
const abgang = (over: Partial<Abgang> = {}): Abgang => ({
  bookingDate: "2026-10-07",
  amount: -59_500,
  counterpartyName: "Musterbank",
  counterpartyIban: null,
  purpose: "Rückbuchung",
  offen: true,
  anbieter: null,
  ...over,
});

describe("kannZurueckholen", () => {
  it("ohne Rechnung und ohne den Zahler: nein", () => {
    expect(kannZurueckholen(abgang(), eingang(), rechnung())).toBe(false);
  });

  it.each<[string, Partial<Abgang>, Partial<OpenItem>]>([
    ["Rechnungsnummer", { purpose: "Rückbuchung RE-2026-0031" }, {}],
    ["Bestellnummer", { purpose: "Rückbuchung Bestellung 4000123456" }, { orderReferences: ["4000123456"] }],
    ["Verwendungszweck der Rechnung", { purpose: "Rückbuchung Kd 4711 Best 2026-1042" }, { paymentReference: "Kd 4711 Best 2026-1042" }],
    ["Referenz der Lastschrift aus Haben", { endToEndId: "HABEN-20261001-0001" }, { references: ["HABEN-20261001-0001"] }],
  ])("nennt die Rechnung über %s: ja, auch wenn der Abgang schon zugeordnet ist", (_fall, ueber, posten) => {
    expect(kannZurueckholen(abgang({ ...ueber, offen: false }), eingang(), rechnung(posten))).toBe(true);
  });

  it("derselbe Zahler nach IBAN oder Name: ja, solange niemand den Abgang zugeordnet hat", () => {
    expect(kannZurueckholen(abgang({ counterpartyIban: "de02 1001 0010 0006 8201 01" }), eingang(), rechnung())).toBe(true);
    expect(kannZurueckholen(abgang({ counterpartyName: "ERIKA  BEISPIEL" }), eingang(), rechnung())).toBe(true);
    expect(kannZurueckholen(abgang({ counterpartyIban: IBAN, offen: false }), eingang(), rechnung())).toBe(false);
  });

  it("Müller ist nicht Möller, und ein leerer Name ist niemand", () => {
    expect(kannZurueckholen(abgang({ counterpartyName: "Möller" }), eingang({ counterpartyName: "Müller" }), rechnung())).toBe(false);
    expect(kannZurueckholen(abgang({ counterpartyName: "" }), eingang({ counterpartyName: "" }), rechnung())).toBe(false);
  });

  it.each(["Etsy", "Amazon", "eBay", "Shopify Payments"])(
    "%s steht als Dienstleister bei jedem Umsatz: der Name sagt nichts, die Bestellnummer schon",
    (name) => {
      const anbieter = name.toLowerCase().split(" ")[0]!;
      const verkauf = eingang({ counterpartyName: name, counterpartyIban: null, purpose: "Bestellung 302-0000000-0000001" });
      const erstattung = (nummer: string) => abgang({ counterpartyName: name, anbieter, purpose: `Erstattung · Bestellung ${nummer}` });
      const posten = rechnung({ orderReferences: ["302-0000000-0000001"] });
      expect(kannZurueckholen(erstattung("302-0000000-0000099"), verkauf, posten)).toBe(false);
      expect(kannZurueckholen(erstattung("302-0000000-0000001"), verkauf, posten)).toBe(true);
    },
  );

  describe("derselbe Zahler, dieselbe Bestellnummer", () => {
    const anZahler = (purpose: string) =>
      kannZurueckholen(abgang({ counterpartyIban: IBAN, purpose }), eingang(), rechnung({ orderReferences: ["4500012345"] }));

    it.each(["Erstattung RE-2026-0012", "Erstattung Rechnung A-117 Bestellung 4500012345", "Rechnungsnummer: 4711", "Schlussrechnung Nr. 4712"])(
      "„%s“ nennt eine andere Rechnung und gehört zu der",
      (purpose) => expect(anZahler(purpose)).toBe(false),
    );

    it.each([
      "Erstattung RE-2026-0012 und RE-2026-0031",
      "Rückzahlung zur Rechnung vom 05.10.2026",
      "Rückzahlung Rechnung 2026-0031",
      "Rückzahlung Rechnung 2026-031",
      "Rückzahlung Rechnung RG20260031",
      "Rückzahlung Rechnung 4500012345",
      "Rechnung 05.10.2026",
      "Rechnung 2026-10-05",
      "Rechnung 10/2026",
      "Rechnung 2026",
      "Rechnung Q4/2026",
      "Rechnung 595 EUR",
      "Rechnung 1.190,00",
      "Rechnung 2. Rate",
      "Rechnungsbetrag 595,00",
      "Referenz 4711",
      "Abrechnung 4711",
    ])("„%s“ nennt keine andere", (purpose) => expect(anZahler(purpose)).toBe(true));
  });

  it("höher als die Zahlung nur bei einer Rückgabe, mit dem Entgelt der Bank; niedriger nie", () => {
    const mitBetrag = (amount: number, purpose: string) => kannZurueckholen(abgang({ amount, purpose }), eingang(), rechnung());
    expect(mitBetrag(-59_800, "RUECKLASTSCHRIFT AM04 RE-2026-0031 ENTGELT 3,00")).toBe(true);
    expect(mitBetrag(-59_800, "Überweisung RE-2026-0031")).toBe(false);
    expect(mitBetrag(-10_000, "RUECKLASTSCHRIFT RE-2026-0031")).toBe(false);
  });

  it.each<[string, Partial<Abgang>, boolean]>([
    ["im Buchungstext der Bank", { type: "RUECKLASTSCHRIFT" }, true],
    ["als „Rückbuchung“", { purpose: "Rückbuchung mangels Deckung RE-2026-0031" }, true],
    ["als „Refund“ der Bank", { purpose: "SEPA Refund RE-2026-0031" }, true],
    ["beim Zahlungsdienstleister, der die Gebühr getrennt bucht", { type: "Payment reversal", anbieter: "paypal" }, false],
  ])("die Rückgabe steht %s", (_fall, ueber, erwartet) => {
    expect(kannZurueckholen(abgang({ amount: -59_800, purpose: "RE-2026-0031", ...ueber }), eingang(), rechnung())).toBe(erwartet);
  });

  it("ein Abgang vor der Zahlung holt sie nicht zurück, einer am selben Tag schon", () => {
    const am = (bookingDate: string) => kannZurueckholen(abgang({ bookingDate, counterpartyIban: IBAN }), eingang(), rechnung());
    expect([am("2026-10-05"), am("2026-10-06")]).toEqual([false, true]);
  });
});

describe("zurueckgeholteZahlungen", () => {
  const [erste, zweite] = [eingang({ bookingDate: "2026-09-30" }), eingang({ bookingDate: "2026-10-05" })];
  const weg = (...abgaenge: Abgang[]) => [...zurueckgeholteZahlungen([zweite, erste], abgaenge, (a, e) => kannZurueckholen(a, e, rechnung()))];
  const erstattung = (bookingDate: string) => abgang({ bookingDate, purpose: "Überzahlung RE-2026-0031" });

  it("eine Erstattung nach zwei Zahlungen gleicht die zweite aus, zwei beide", () => {
    expect(weg(erstattung("2026-10-08"))).toEqual([zweite]);
    expect(weg(erstattung("2026-10-08"), erstattung("2026-10-09"))).toEqual([zweite, erste]);
  });

  it("zwischen den Zahlungen trifft sie nur die erste", () => {
    expect(weg(erstattung("2026-10-02"))).toEqual([erste]);
  });

  it("nach einer Rückgabe der Bank zählt keine der Zahlungen davor", () => {
    expect(weg(abgang({ bookingDate: "2026-10-08", purpose: "Rücklastschrift RE-2026-0031" }))).toEqual([erste, zweite]);
    expect(weg(abgang({ bookingDate: "2026-10-02", purpose: "Rücklastschrift RE-2026-0031" }))).toEqual([erste]);
  });

  it("„Payment refund“ beim Zahlungsdienstleister ist eine Erstattung, „Chargeback“ eine Rückgabe", () => {
    const beiPayPal = (type: string) => abgang({ bookingDate: "2026-10-08", purpose: "RE-2026-0031", type, anbieter: "paypal" });
    expect(weg(beiPayPal("Payment refund"))).toEqual([zweite]);
    expect(weg(beiPayPal("Chargeback"))).toEqual([erste, zweite]);
  });
});
