import { describe, expect, it } from "vitest";
import { kennzahlenAusJournal } from "@haben/core";
import { datevJournal } from "./datev-journal.ts";
import { parseDatevBuchungsstapel } from "./datev.ts";

// DATEV-Buchungsstapel als Buchungen fürs Journal; die Beträge sind erfunden

interface Zeile {
  betrag: string;
  sh?: "S" | "H";
  konto: string;
  gegen: string;
  bu?: string;
  datum?: string;
  nummer?: string;
}

function stapel(zeilen: Zeile[], skr = "03"): ReturnType<typeof parseDatevBuchungsstapel> {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, {
    0: "EXTF",
    1: "700",
    2: "21",
    3: "Buchungsstapel",
    4: "12",
    12: "20250101",
    13: "4",
    14: "20250101",
    15: "20251231",
    21: "EUR",
    26: skr,
  });
  const titel = [
    "Umsatz (ohne Soll/Haben-Kz)",
    "Soll/Haben-Kennzeichen",
    "WKZ Umsatz",
    "Konto",
    "Gegenkonto (ohne BU-Schlüssel)",
    "BU-Schlüssel",
    "Belegdatum",
    "Buchungstext",
    "Beleginfo - Art 1",
    "Beleginfo - Inhalt 1",
  ];
  const rows = zeilen.map((z) => [
    z.betrag,
    z.sh ?? "H",
    "EUR",
    z.konto,
    z.gegen,
    z.bu ?? "",
    z.datum ?? "1503",
    "Text",
    z.nummer ? "Buchungsnummer" : "",
    z.nummer ?? "",
  ]);
  const text = [kopf, titel, ...rows].map((r) => r.map((f) => `"${f}"`).join(";")).join("\r\n");
  return parseDatevBuchungsstapel(new TextEncoder().encode(text));
}

const zeilenOhneNull = (j: ReturnType<typeof datevJournal>) => j.entries.map((e) => e.lines);

describe("DATEV-Buchungsstapel als Journal", () => {
  it("teilt die Vorsteuer ab und trägt den Schlüssel an der Bemessungsgrundlage", () => {
    const j = datevJournal(stapel([{ betrag: "119,00", konto: "1200", gegen: "4930", bu: "9", nummer: "12" }]), { kontenrahmen: "SKR03" });
    expect(j.probleme).toEqual([]);
    expect(j.entries[0]).toMatchObject({
      externalId: "2025/12",
      date: "2025-03-15",
      lines: [
        { account: "4930", debit: 10_000, credit: 0, taxCode: "VSt19" },
        { account: "1200", debit: 0, credit: 11_900, taxCode: null },
        { account: "1576", debit: 1_900, credit: 0, taxCode: "VSt19" },
      ],
    });
    expect(kennzahlenAusJournal("SKR03", "soll", zeilenOhneNull(j))).toMatchObject({ kz66: 1_900 });
  });

  it("Erlös mit Personenkonto und Automatikkonto: Kz 81 aus der Erlöszeile", () => {
    const j = datevJournal(stapel([{ betrag: "1190,00", sh: "S", konto: "10000", gegen: "8400", nummer: "1" }]), { kontenrahmen: "SKR03" });
    expect(j.entries[0]!.lines).toEqual([
      { account: "10000", debit: 119_000, credit: 0, taxCode: null },
      { account: "8400", debit: 0, credit: 100_000, taxCode: "USt19" },
      { account: "1776", debit: 0, credit: 19_000, taxCode: "USt19" },
    ]);
    expect(kennzahlenAusJournal("SKR03", "soll", zeilenOhneNull(j))).toMatchObject({ kz81: 100_000, tax81: 19_000 });
  });

  it("§ 13b nur mit angegebenem Fall, je Schlüssel oder je Buchung", () => {
    const s = stapel([
      { betrag: "100,00", konto: "1200", gegen: "4964", bu: "511", nummer: "1" },
      { betrag: "50,00", konto: "1200", gegen: "4964", bu: "94", nummer: "2" },
    ]);
    expect(datevJournal(s, { kontenrahmen: "SKR03" }).probleme).toEqual([
      expect.stringMatching(/^Buchung 2025\/1 \(Zeile 3\): § 13b mit Schlüssel 511/),
      expect.stringMatching(/^Buchung 2025\/2 \(Zeile 4\): § 13b mit Schlüssel 94/),
    ]);
    const j = datevJournal(s, { kontenrahmen: "SKR03", rc: { schluessel: { "511": "eu", "94": "eu" }, buchungen: { "2025/2": "drittland" } } });
    expect(j.probleme).toEqual([]);
    expect(kennzahlenAusJournal("SKR03", "soll", zeilenOhneNull(j))).toMatchObject({ kz46: 10_000, kz47: 1_900, kz84: 5_000, kz85: 950, kz67: 2_850 });
  });

  it("§ 13b über ein Automatikkonto ohne Schlüssel: Fall je Konto", () => {
    const s = stapel([{ betrag: "100,00", konto: "1200", gegen: "3125", nummer: "3" }]);
    expect(datevJournal(s, { kontenrahmen: "SKR03" }).probleme).toEqual([expect.stringContaining("§ 13b mit Automatikkonto 3125")]);
    const j = datevJournal(s, { kontenrahmen: "SKR03", rc: { konten: { "3125": "drittland" } } });
    expect(kennzahlenAusJournal("SKR03", "soll", zeilenOhneNull(j))).toMatchObject({ kz84: 10_000, kz85: 1_900, kz67: 1_900 });
  });

  it("lehnt Saldenvorträge und unbekannte Steuerschlüssel ab, statt brutto zu buchen", () => {
    const j = datevJournal(
      stapel([
        { betrag: "500,00", sh: "S", konto: "1200", gegen: "9000", nummer: "1" },
        { betrag: "10,00", konto: "1200", gegen: "4930", bu: "7777", nummer: "2" },
      ]),
      { kontenrahmen: "SKR03" },
    );
    expect(j.probleme).toEqual([
      "Buchung 2025/1 (Zeile 3): Saldenvortrag; den bucht die Eröffnung in Haben.",
      "Buchung 2025/2 (Zeile 4): Steuer nicht eindeutig (Steuerschlüssel 7777).",
    ]);
  });

  it("lehnt einen Stapel in einem anderen Kontenrahmen ab", () => {
    expect(datevJournal(stapel([{ betrag: "1,00", konto: "1800", gegen: "6815" }], "04"), { kontenrahmen: "SKR03" }).probleme).toEqual([
      "Der Stapel ist im Kontenrahmen SKR04, eingestellt ist SKR03.",
    ]);
  });
});
