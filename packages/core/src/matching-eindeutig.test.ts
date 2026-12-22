import { describe, expect, it } from "vitest";
import { skontoZahlfristen } from "./skonto.ts";
import { eindeutigeRechnungszahlung, mehrfacheNummern, nenntRechnungImVorschlag, suggestMatches, type MatchTransaction, type OpenItem } from "./matching.ts";

const rechnung = (over: Partial<OpenItem> = {}): OpenItem => ({
  type: "invoice",
  id: "r31",
  number: "2026-031",
  date: "2026-09-05",
  dueDate: "2026-09-19",
  open: 59_500,
  partyName: "Nordwerk Software GmbH",
  partyIbans: [],
  ...over,
});

const umsatz = (over: Partial<MatchTransaction> = {}): MatchTransaction => ({
  bookingDate: "2026-10-01",
  amount: 59_500,
  counterpartyName: "NORDWERK SOFTWARE GMBH",
  purpose: "Rechnung 2026-031",
  ...over,
});

/** Wie die Automatik: alle Vorschläge, nicht nur der beste; der Umsatz in Euro, wenn nichts anderes steht */
const eindeutig = (tx: MatchTransaction, items: OpenItem[], currency = "EUR") =>
  eindeutigeRechnungszahlung({ ...tx, currency }, suggestMatches(tx, items, items.length));

describe("eindeutigeRechnungszahlung", () => {
  it("exakter Betrag und Rechnungsnummer im Verwendungszweck, sonst kein Posten: eindeutig", () => {
    expect(eindeutig(umsatz(), [rechnung()])?.item.id).toBe("r31");
  });

  it("eine weitere, größere Rechnung desselben Kunden ohne Nummer im Verwendungszweck stört nicht", () => {
    const andere = rechnung({ id: "r40", number: "2026-040", open: 119_000, partyIbans: ["DE89370400440532013000"] });
    expect(eindeutig(umsatz({ counterpartyIban: "DE89370400440532013000" }), [rechnung(), andere])?.item.id).toBe("r31");
  });

  it("die EndToEndId einer Lastschrift aus Haben zählt wie die Rechnungsnummer", () => {
    const item = rechnung({ references: ["HABEN-LS-20261001-0001"] });
    expect(eindeutig(umsatz({ purpose: "Einzug", endToEndId: "HABEN-LS-20261001-0001" }), [item])?.item.id).toBe("r31");
  });

  it("der eindeutige Verwendungszweck einer Rechnung aus einem Fremdsystem zählt wie die Rechnungsnummer", () => {
    const item = rechnung({ number: "SHOP-1042", paymentReference: "Bestellung 77123456" });
    expect(eindeutig(umsatz({ purpose: "Bestellung 77123456" }), [item])?.item.id).toBe("r31");
  });

  it("ein Umsatz in anderer Währung als die Rechnung: kein Treffer, auch bei gleichem Betrag und ganzer Nummer", () => {
    expect(eindeutig(umsatz(), [rechnung()], "USD")).toBeNull();
    expect(eindeutig(umsatz(), [rechnung({ currency: "EUR" })], "CHF")).toBeNull();
  });

  it("ohne Rechnungsnummer im Verwendungszweck: kein Treffer, auch bei exaktem Betrag, IBAN und Name", () => {
    const item = rechnung({ partyIbans: ["DE89370400440532013000"] });
    expect(eindeutig(umsatz({ purpose: "Danke", counterpartyIban: "DE89370400440532013000" }), [item])).toBeNull();
  });

  it("abweichender Betrag: kein Treffer", () => {
    expect(eindeutig(umsatz({ amount: 59_400 }), [rechnung()])).toBeNull();
    expect(eindeutig(umsatz({ amount: 60_000 }), [rechnung()])).toBeNull();
  });

  it("zwei Rechnungen mit demselben Betrag: kein Treffer, auch wenn nur eine Nummer genannt ist", () => {
    expect(eindeutig(umsatz(), [rechnung(), rechnung({ id: "r32", number: "2026-032" })])).toBeNull();
  });

  it("zwei Rechnungsnummern im Verwendungszweck: kein Treffer", () => {
    const zweite = rechnung({ id: "r32", number: "2026-032", open: 119_000 });
    expect(eindeutig(umsatz({ purpose: "Rechnungen 2026-031 und 2026-032" }), [rechnung(), zweite])).toBeNull();
  });

  it("ein Beleg oder eine Voranmeldung mit demselben Betrag (Erstattung): kein Treffer", () => {
    const beleg: OpenItem = { type: "document", id: "b1", number: "G-17", date: "2026-09-30", open: 59_500, partyName: "Lieferant", partyIbans: [] };
    expect(eindeutig(umsatz(), [rechnung(), beleg])).toBeNull();
  });

  it("Zahlung mit Skonto: kein Treffer", () => {
    const item = rechnung({ skonto: skontoZahlfristen([{ days: 30, percent: 200 }], "2026-09-05", 59_500, null) });
    expect(eindeutig(umsatz({ amount: 58_310 }), [item])).toBeNull();
  });

  it("Rechnung mit offener Korrektur: kein Treffer, auch wenn der volle Betrag kommt", () => {
    const item = rechnung({ openCorrections: [{ id: "k1", number: "2026-033", open: -10_000 }] });
    expect(eindeutig(umsatz(), [item])).toBeNull();
    expect(eindeutig(umsatz({ amount: 49_500 }), [item])).toBeNull();
  });

  it("Rechnung in Fremdwährung: kein Treffer", () => {
    expect(eindeutig(umsatz(), [rechnung({ currency: "USD" })])).toBeNull();
  });

  it("Ausgang: kein Treffer, auch bei einer Erstattung mit Rechnungsnummer", () => {
    expect(eindeutig(umsatz({ amount: -59_500 }), [rechnung({ open: -59_500 })])).toBeNull();
  });

  describe("Rechnungsnummer mit Buchstaben: nur vollständig und für sich stehend", () => {
    const re1001 = rechnung({ number: "RE-1001" });

    it("„Rechnung RE-1001 vom …“: eindeutig", () => {
      expect(eindeutig(umsatz({ purpose: "Rechnung RE-1001 vom 05.09.2026" }), [re1001])?.item.id).toBe("r31");
    });

    it("klein geschrieben und mit Leerzeichen statt Bindestrich: eindeutig", () => {
      expect(eindeutig(umsatz({ purpose: "re 1001" }), [re1001])?.item.id).toBe("r31");
      expect(eindeutig(umsatz({ purpose: "Rg. RE1001" }), [re1001])?.item.id).toBe("r31");
    });

    it("„Ware 1001“ nennt nur die Ziffern: kein Treffer, obwohl der Betrag genau passt", () => {
      expect(eindeutig(umsatz({ purpose: "Ware 1001" }), [re1001])).toBeNull();
    });

    it("die Nummer als Teil einer längeren Folge („XRE-1001“, „RE-10012“): kein Treffer", () => {
      expect(eindeutig(umsatz({ purpose: "Zahlung XRE-1001" }), [re1001])).toBeNull();
      expect(eindeutig(umsatz({ purpose: "Zahlung RE-10012" }), [re1001])).toBeNull();
    });

    it("„Ware 1001“ bleibt ein Vorschlag zum Bestätigen", () => {
      const [vorschlag] = suggestMatches(umsatz({ purpose: "Ware 1001" }), [re1001], 1);
      expect(vorschlag?.item.id).toBe("r31");
    });
  });

  it("ohne Vorschlag: kein Treffer", () => {
    expect(eindeutigeRechnungszahlung({ ...umsatz(), currency: "EUR" }, [])).toBeNull();
  });
});

describe("eindeutigeRechnungszahlung beim Zahlungsdienstleister: die Bestellnummer reicht (#3714)", () => {
  /** Beim Zahlungsdienstleister nennt der Umsatz die Bestellung, nicht die Rechnung */
  const beimDienstleister = (tx: MatchTransaction, items: OpenItem[]) =>
    eindeutigeRechnungszahlung({ ...tx, currency: "EUR" }, suggestMatches(tx, items, items.length), { bestellnummerReicht: true });
  const zahlung = umsatz({ counterpartyName: "", purpose: "Zahlung · Bestellung 4000123456" });
  const bestellt = rechnung({ orderReferences: ["4000123456"] });

  it("ganze Bestellnummer und exakter Betrag: eindeutig", () => {
    expect(beimDienstleister(zahlung, [bestellt])?.item.id).toBe("r31");
  });

  it("am Bankkonto reicht die Bestellnummer weiterhin nicht", () => {
    expect(eindeutig(zahlung, [bestellt])).toBeNull();
  });

  it("die Rechnungsnummer zählt wie am Bankkonto", () => {
    expect(beimDienstleister(umsatz(), [rechnung()])?.item.id).toBe("r31");
  });

  it("nur Name und Betrag: kein Treffer", () => {
    expect(beimDienstleister(umsatz({ purpose: "Zahlung · kunde@nordwerk.example" }), [bestellt])).toBeNull();
  });

  it("Bestellnummer als Teil einer längeren oder zu kurze Bestellnummer: kein Treffer", () => {
    expect(beimDienstleister(umsatz({ purpose: "Bestellung 40001234567" }), [bestellt])).toBeNull();
    expect(beimDienstleister(umsatz({ purpose: "Bestellung 4711" }), [rechnung({ orderReferences: ["4711"] })])).toBeNull();
  });

  it("Text ohne Ziffer im Feld Bestellnummer ist keine Nummer: kein Treffer", () => {
    expect(beimDienstleister(umsatz({ purpose: "Zahlung · telefonisch bestellt" }), [rechnung({ orderReferences: ["telefonisch"] })])).toBeNull();
  });

  it("mit Trennzeichen angehängte Ziffern gehören zur Nummer: der Abruf 4000123456-20 ist nicht die Bestellung 4000123456", () => {
    expect(beimDienstleister(umsatz({ purpose: "Bestellung 4000123456-20" }), [bestellt])).toBeNull();
    expect(beimDienstleister(umsatz({ purpose: "Bestellung 2026-4000123456" }), [bestellt])).toBeNull();
    expect(beimDienstleister(umsatz({ purpose: "Bestellung WC-4000123456 · Shop" }), [bestellt])?.item.id).toBe("r31");
  });

  it.each(["4000123456 / 20", "4000123456–20", "4000123456:20", "20–4000123456"])("auch „%s“ ist nicht die Bestellung 4000123456", (nummer) => {
    expect(beimDienstleister(umsatz({ purpose: `Bestellung ${nummer}` }), [bestellt])).toBeNull();
  });

  it.each(["Bestellung 4000123456 06.10.2026", "Order 4000123456 - Etsy", "4000123456: Danke", "06.10.2026 - 4000123456"])(
    "„%s“ nennt die Bestellung 4000123456",
    (purpose) => {
      expect(beimDienstleister(umsatz({ purpose }), [bestellt])?.item.id).toBe("r31");
    },
  );

  it.each([
    "Bestellung #1001",
    "Payment for Order 1001",
    "Auftrag Nr. 1001",
    "Zahlung · #1001",
    "Express Checkout payment · WC-1001 · 9XY12345AB678901C",
    "Zahlung · Best.-Nr. 1001",
    "Zahlung · Onlinebestellung 1001",
    "Zahlung · PO 1001",
    "Zahlung · Order reference 1001",
    "Zahlung · Bestellung vom 06.10.2026: 1001",
    "Zahlung · Rechnung zur Bestellung 1001",
    "Zahlung · Store 1001",
    "Zahlung · Rechnung 1001A",
    "Zahlung · 1001 Nächte, Hörbuch",
  ])("„%s“ nennt die Rechnung mit der Nummer 1001 nicht", (purpose) => {
    expect(beimDienstleister(umsatz({ purpose }), [rechnung({ number: "1001" })])).toBeNull();
  });

  it.each([
    "Rechnung 1001",
    "Rechnung #1001",
    "Zahlung · 1001 · Danke",
    "1001",
    "Bestellung #1000 · Rechnung 1001",
    "Zahlung · Rechnungsnummer #1001",
    "Zahlung · Rechnung Nr. #1001",
    "Zahlung · Invoice No. #1001",
    "Zahlung · RE-1001",
    "Zahlung · Bestellung/Rechnung 1001",
  ])("„%s“ nennt die Rechnung 1001", (purpose) => {
    expect(beimDienstleister(umsatz({ purpose }), [rechnung({ number: "1001" })])?.item.id).toBe("r31");
  });

  it.each<[string, boolean]>([
    ["2026-001 Webdesign Oktober", true],
    ["Zahlung · 2026-001 Webdesign", true],
    ["Rechnung 2026001", true],
    ["2026001 Webdesign", false],
    ["2026-001-17", false],
    ["2026-0012 Webdesign", false],
    ["Webdesign Oktober 2026-001", false],
    ["WC-2026-001", false],
    ["Angebot AN-2026-001", false],
    ["Bestell-Nr. 2026-001", false],
    ["Kundennummer 2026-001", false],
    ["Zahlung #2026-001", false],
  ])("„%s“ und die Rechnung 2026-001: mit Trennzeichen reicht sie am Anfang eines Feldes (%s)", (purpose, genannt) => {
    expect(beimDienstleister(umsatz({ purpose }), [rechnung({ number: "2026-001" })]) !== null).toBe(genannt);
  });

  it.each(["Zahlung · #RE-2026-0031", "Bestellung RE-2026-0031"])(
    "„%s“ nennt die Rechnung RE-2026-0031: Mit Buchstaben ist sie keine Bestellnummer",
    (purpose) => {
      expect(beimDienstleister(umsatz({ purpose }), [rechnung({ number: "RE-2026-0031" })])?.item.id).toBe("r31");
    },
  );

  // Der Text kommt vom Käufer
  it.each([
    ["Leerzeichen", `1${" ".repeat(200_000)}`],
    ["Wörter für Rechnung", "rechnung#re ".repeat(16_000)],
    ["Felder", "· ".repeat(100_000)],
    ["Ziffern mit Trennzeichen", "1-".repeat(100_000)],
    ["Bestellungen", "bestellung 1111-111 ".repeat(10_000)],
    ["Beträge", "re 1.".repeat(40_000)],
  ])("ein langer Text mit vielen Anfängen bleibt schnell: %s", (_fall, purpose) => {
    const start = performance.now();
    const posten = rechnung({ number: "1111-111", orderReferences: ["11111111111111111111"] });
    beimDienstleister(umsatz({ purpose: `${purpose} 1111111` }), [posten]);
    nenntRechnungImVorschlag(umsatz({ purpose }), posten);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("eine geteilte und eine eigene Bestellnummer im Umsatz: die eigene reicht", () => {
    const abruf = rechnung({ orderReferences: ["4000123456", "AU-2026-0042"], sharedOrderReferences: ["4000123456"] });
    expect(beimDienstleister(umsatz({ purpose: "AU-2026-0042 · Rahmenbestellung 4000123456" }), [abruf])?.item.id).toBe("r31");
  });

  it("abweichender Betrag: kein Treffer", () => {
    expect(beimDienstleister({ ...zahlung, amount: 59_400 }, [bestellt])).toBeNull();
  });

  it("zwei offene Rechnungen mit derselben Bestellnummer und demselben Betrag: kein Treffer", () => {
    expect(beimDienstleister(zahlung, [bestellt, rechnung({ id: "r32", number: "2026-032", orderReferences: ["4000123456"] })])).toBeNull();
  });

  it("die Bestellnummer steht noch an einer anderen, schon bezahlten Rechnung: kein Treffer, die Rechnungsnummer reicht weiter", () => {
    const rahmen = rechnung({ orderReferences: ["4000123456"], sharedOrderReferences: ["4000123456"] });
    expect(beimDienstleister(zahlung, [rahmen])).toBeNull();
    expect(beimDienstleister(umsatz({ purpose: "Bestellung 4000123456, Rechnung 2026-031" }), [rahmen])?.item.id).toBe("r31");
  });
});

describe("nenntRechnungImVorschlag", () => {
  const rahmen = rechnung({ orderReferences: ["4500012345"] });

  it("die Bestellnummer reicht, außer der Umsatz nennt eine andere Rechnung", () => {
    const nennt = (purpose: string) => nenntRechnungImVorschlag(umsatz({ purpose }), rahmen);
    expect([nennt("Bestellung 4500012345"), nennt("Rechnung A-117 Bestellung 4500012345"), nennt("Danke")]).toEqual([true, false, false]);
    expect(nennt("Rechnung 4500012345")).toBe(true);
  });
});

describe("mehrfacheNummern", () => {
  it("nennt Nummern, die an mehr als einer Rechnung stehen, in jeder Schreibweise", () => {
    expect(mehrfacheNummern([["PO-4711-A", "88001"], ["po 4711 a"], ["88002"]])).toEqual(new Set(["PO-4711-A", "po 4711 a"]));
  });

  it("dieselbe Nummer in zwei Feldern einer Rechnung zählt einmal", () => {
    expect(mehrfacheNummern([["PO-4711", "PO 4711"], ["88002"]])).toEqual(new Set());
  });
});
