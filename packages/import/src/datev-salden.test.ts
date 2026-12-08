import { describe, expect, it } from "vitest";
import { datevSachkontenSalden, datevSalden, hasOpeningBalances } from "./index.ts";

const b = (amount: number, side: "S" | "H", account: string, contraAccount: string, buKey = "") => ({ amount, side, account, contraAccount, buKey });

describe("Salden je Konto aus dem Buchungsstapel", () => {
  it("teilt Automatikkonten und BU-Schlüssel in netto und Steuer auf (SKR03)", () => {
    expect(
      datevSalden(
        [
          b(11900, "S", "1200", "8400"), // Erlös 19 % über Automatik
          b(10700, "H", "8300", "1200"), // Erlös 7 %, Konto und Gegenkonto vertauscht
          b(1190, "S", "4930", "1200", "9"), // Bürobedarf mit 19 % Vorsteuer
          b(2140, "S", "4940", "1200", "08"), // Fachliteratur mit 7 % Vorsteuer, BU zweistellig
          b(5000, "S", "1200", "8120"), // steuerfrei
        ],
        "SKR03",
      ),
    ).toEqual([
      { account: "1200", saldo: 11900 + 10700 - 1190 - 2140 + 5000 },
      { account: "1571", saldo: 140 },
      { account: "1576", saldo: 190 },
      { account: "1771", saldo: -700 },
      { account: "1776", saldo: -1900 },
      { account: "4930", saldo: 1000 },
      { account: "4940", saldo: 2000 },
      { account: "8120", saldo: -5000 },
      { account: "8300", saldo: -10000 },
      { account: "8400", saldo: -10000 },
    ]);
  });

  it("nimmt bei BU 40 den Betrag netto und lässt gebuchte Steuer stehen (SKR04)", () => {
    expect(
      datevSalden(
        [
          b(10000, "S", "1800", "4400", "40"),
          b(1900, "S", "1800", "3806"),
          b(11900, "S", "1800", "4400"), // Automatik 19 %
          b(5350, "S", "5300", "1800"), // Wareneingang 7 % über Automatik
        ],
        "SKR04",
      ),
    ).toEqual([
      { account: "1401", saldo: 350 },
      { account: "1800", saldo: 10000 + 1900 + 11900 - 5350 },
      { account: "3806", saldo: -1900 - 1900 },
      { account: "4400", saldo: -10000 - 10000 },
      { account: "5300", saldo: 5000 },
    ]);
  });

  it("bucht Debitoren und Kreditoren auf die Sammelkonten (SKR03)", () => {
    expect(
      datevSalden(
        [
          b(11900, "S", "10001", "8400"), // Ausgangsrechnung an Debitor
          b(11900, "S", "1200", "10001"), // Zahlungseingang
          b(5950, "H", "70001", "4930", "9"), // Eingangsrechnung von Kreditor
        ],
        "SKR03",
      ),
    ).toEqual([
      { account: "1200", saldo: 11900 },
      { account: "1576", saldo: 950 },
      { account: "1600", saldo: -5950 },
      { account: "1776", saldo: -1900 },
      { account: "4930", saldo: 5000 },
      { account: "8400", saldo: -10000 },
    ]);
  });

  it("bucht Debitoren und Kreditoren auf die Sammelkonten (SKR04)", () => {
    expect(datevSalden([b(11900, "S", "10001", "4400"), b(1190, "H", "70001", "6815", "9")], "SKR04")).toEqual([
      { account: "1200", saldo: 11900 },
      { account: "1406", saldo: 190 },
      { account: "3300", saldo: -1190 },
      { account: "3806", saldo: -1900 },
      { account: "4400", saldo: -10000 },
      { account: "6815", saldo: 1000 },
    ]);
  });

  it("kürzt fünfstellige Sachkonten und erkennt sechsstellige Personenkonten (Sachkontenlänge 5)", () => {
    expect(
      datevSalden(
        [
          { ...b(11900, "S", "100001", "84000"), accountLength: 5 },
          { ...b(11900, "S", "12000", "100001"), accountLength: 5 },
        ],
        "SKR03",
      ),
    ).toEqual([
      { account: "1200", saldo: 11900 },
      { account: "1776", saldo: -1900 },
      { account: "8400", saldo: -10000 },
    ]);
  });

  it.each([
    ["SKR03", "0420", "1200", "1576", "1776"],
    ["SKR04", "0690", "1800", "1406", "3806"],
  ] as const)("teilt bei Anlagen den BU-Schlüssel in netto und Steuer (%s)", (kontenrahmen, anlage, bank, vorsteuer, ust) => {
    expect(
      datevSalden(
        [
          b(11900, "S", anlage, bank, "9"), // Kauf mit 19 % Vorsteuer
          b(2380, "H", anlage, bank, "3"), // Verkauf eines Teils mit 19 % Umsatzsteuer
        ],
        kontenrahmen,
      ),
    ).toEqual(
      [
        { account: anlage, saldo: 10000 - 2000 },
        { account: bank, saldo: -11900 + 2380 },
        { account: vorsteuer, saldo: 1900 },
        { account: ust, saldo: -380 },
      ].sort((x, y) => x.account.localeCompare(y.account, "de", { numeric: true })),
    );
  });

  it("ergibt in der Summe immer null", () => {
    const salden = datevSalden([b(11900, "S", "1200", "8400"), b(2140, "S", "4940", "1200", "8"), b(333, "H", "8300", "1200")], "SKR03");
    expect(salden.reduce((s, r) => s + r.saldo, 0)).toBe(0);
  });
});

describe("Eröffnungsbilanz im Stapel", () => {
  it("erkennt Buchungen gegen die Saldenvortragskonten", () => {
    expect(hasOpeningBalances([b(500000, "S", "1200", "9000")])).toBe(true);
    expect(hasOpeningBalances([b(500000, "H", "9008", "10001")])).toBe(true);
    expect(hasOpeningBalances([b(11900, "S", "1200", "8400")])).toBe(false);
  });

  it("Kreditoren 90000 bis 99999 sind keine Saldenvortragskonten, das Summenvortragskonto 9090 auch nicht", () => {
    // DATEV-Kontenrahmen 2026, Klasse 9: 70000–99999 Kreditoren; 9090 Summenvortragskonto
    expect(hasOpeningBalances([b(5950, "H", "90001", "4930")])).toBe(false);
    expect(hasOpeningBalances([b(5950, "H", "90080", "4930")])).toBe(false);
    expect(hasOpeningBalances([b(5950, "S", "1200", "9090")])).toBe(false);
  });
});

describe("Sachkontenlänge 8 (Höchstwert laut DATEV-Format)", () => {
  it("kürzt achtstellige Sachkonten, Personenkonten haben neun Stellen", () => {
    const lang = (x: ReturnType<typeof b>) => ({ ...x, accountLength: 8 });
    expect(hasOpeningBalances([lang(b(500000, "H", "90090000", "700000001"))])).toBe(true);
    expect(datevSalden([lang(b(11900, "S", "100000001", "84000000")), lang(b(5950, "H", "700000001", "49300000", "9"))], "SKR03")).toEqual([
      { account: "1400", saldo: 11900 },
      { account: "1576", saldo: 950 },
      { account: "1600", saldo: -5950 },
      { account: "1776", saldo: -1900 },
      { account: "4930", saldo: 5000 },
      { account: "8400", saldo: -10000 },
    ]);
  });
});

describe("Eröffnungsbilanz im Stapel mit Sachkontenlänge 5", () => {
  it("erkennt die fünfstelligen Saldenvortragskonten 90000 bis 90090", () => {
    expect(hasOpeningBalances([{ ...b(500000, "S", "12000", "90000"), accountLength: 5 }])).toBe(true);
    expect(hasOpeningBalances([{ ...b(500000, "H", "90080", "100001"), accountLength: 5 }])).toBe(true);
    expect(hasOpeningBalances([{ ...b(11900, "S", "12000", "84000"), accountLength: 5 }])).toBe(false);
  });
});

describe("Kontonummern und Personenkonten wie im Kontennachweis (#2595)", () => {
  // DATEV schreibt Sachkonten ohne führende Null (320 statt 0320); Konten erfunden, Beträge erfunden
  it.each([
    ["SKR03", ["320", "0320"], ["800", "0800"], ["977", "0977"], "1200"],
    ["SKR04", ["520", "0520"], ["650", "0650"], ["2900", "2900"], "1800"],
  ] as const)("ergänzt die führende Null bei Sachkonten (%s)", (kontenrahmen, [a, a4], [c, c4], [d, d4], bank) => {
    const stapel = [b(3_000_000, "S", a, bank), b(500_000, "S", c, bank), b(3_500_000, "S", bank, d)];
    expect(datevSalden(stapel, kontenrahmen)).toEqual(
      [
        { account: a4, saldo: 3_000_000 },
        { account: c4, saldo: 500_000 },
        { account: d4, saldo: -3_500_000 },
      ].sort((x, y) => x.account.localeCompare(y.account, "de", { numeric: true })),
    );
  });

  it("ergänzt die führende Null auch bei Sachkontenlänge 5", () => {
    expect(datevSalden([{ ...b(100_000, "S", "3200", "12000"), accountLength: 5 }], "SKR03")).toEqual([
      { account: "0320", saldo: 100_000 },
      { account: "1200", saldo: -100_000 },
    ]);
  });

  it.each([
    ["SKR03", "1200", "8400", "4930", "1400", "1600", "1500", "1700"],
    ["SKR04", "1800", "4400", "6815", "1200", "3300", "1300", "3500"],
  ] as const)(
    "saldiert jedes Personenkonto für sich: Gegensalden unter den sonstigen Posten (%s)",
    (kontenrahmen, bank, erloes, aufwand, forderungen, verbindlichkeiten, sonstigeVg, sonstigeVb) => {
      const stapel = [
        b(11_900, "S", "10001", erloes), // Debitor mit Sollsaldo: Forderung
        b(2_380, "S", bank, "10002"), // Debitor mit Habensaldo: Kunde hat vorausgezahlt
        b(5_950, "H", "70001", aufwand), // Kreditor mit Habensaldo: Verbindlichkeit
        b(1_000, "S", "70002", bank), // Kreditor mit Sollsaldo: Lieferant hat zu viel bekommen
      ];
      const s = Object.fromEntries(datevSalden(stapel, kontenrahmen).map((r) => [r.account, r.saldo]));
      expect(s[forderungen]).toBe(11_900);
      expect(s[sonstigeVb]).toBe(-2_380);
      expect(s[verbindlichkeiten]).toBe(-5_950);
      expect(s[sonstigeVg]).toBe(1_000);
    },
  );
});

describe("Personenkonten über den Jahreswechsel", () => {
  it("gleicht einen offenen Posten aus dem Vorjahr aus, statt ihn als Gegensaldo umzuschlagen", () => {
    const vorjahr = [b(11_900, "S", "10001", "8400"), b(5_950, "H", "70001", "4930", "9")];
    const jahr = [b(11_900, "S", "1200", "10001"), b(5_950, "S", "70001", "1200")];
    // Sachkonten aus dem Jahr; Personenkonten zum Jahresende mit den Vorjahren, beide ausgeglichen
    expect(datevSalden(jahr, "SKR03", vorjahr)).toEqual([{ account: "1200", saldo: 11_900 - 5_950 }]);
    expect(datevSachkontenSalden(vorjahr, "SKR03")).toEqual([
      { account: "1576", saldo: 950 },
      { account: "1776", saldo: -1_900 },
      { account: "4930", saldo: 5_000 },
      { account: "8400", saldo: -10_000 },
    ]);
  });
});
