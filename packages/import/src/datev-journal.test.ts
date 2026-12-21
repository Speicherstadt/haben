import { describe, expect, it } from "vitest";
import { abschluss, kennzahlenAusJournal } from "@haben/core";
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

  // Umbuchung zwischen zwei Erlöskonten mit Automatik (8400 mit 19 %, 8300 mit 7 %): DATEV teilt auf beiden Seiten ab, jede
  // Bemessungsgrundlage gehört in die Kennzahl ihres Satzes. 119,00 brutto zu 19 % = 100,00 netto; 119,00 zu 7 % = 111,21 netto.
  it("Automatik auf beiden Seiten: jede Bemessungsgrundlage mit ihrem eigenen Steuerschlüssel", () => {
    const j = datevJournal(stapel([{ betrag: "119,00", sh: "S", konto: "8400", gegen: "8300", nummer: "7" }]), { kontenrahmen: "SKR03" });
    expect(j.probleme).toEqual([]);
    expect(kennzahlenAusJournal("SKR03", "soll", zeilenOhneNull(j))).toMatchObject({ kz81: -10_000, tax81: -1_900, kz86: 11_121, tax86: 779 });
  });

  // Ein neuer Export desselben Jahres mit einer nachgebuchten Zeile davor: Buchung 2025/12 ist unverändert und muss beim
  // zweiten Lauf als schon übernommen gelten (Payload-Hash in external-import.ts), nicht als „verändert“.
  it("dieselbe Buchung bleibt gleich, wenn ein neuer Export eine Zeile davor einfügt", () => {
    const buchung = { betrag: "119,00", konto: "1200", gegen: "4930", bu: "9", nummer: "12" };
    const erst = datevJournal(stapel([buchung]), { kontenrahmen: "SKR03" });
    const neu = datevJournal(stapel([{ betrag: "10,00", konto: "1200", gegen: "4930", bu: "9", nummer: "11" }, buchung]), { kontenrahmen: "SKR03" });
    expect(neu.entries.find((e) => e.externalId === "2025/12")).toEqual(erst.entries[0]);
  });

  // Sachkontenlänge 5: Personenkonten sind sechsstellig (DATEV-Format, Feld Konto). Haben kennt Personenkonten nur
  // fünfstellig (personenkontoRolle); ein sechsstelliges im Journal hätte im Abschluss keinen Posten.
  it("Sachkontenlänge 5: das Personenkonto hat im Abschluss einen Posten oder die Buchung wird abgelehnt", () => {
    const s = stapel([{ betrag: "1190,00", sh: "S", konto: "100000", gegen: "84000", nummer: "1" }]);
    const j = datevJournal({ ...s, header: { ...s.header, accountLength: 5 } }, { kontenrahmen: "SKR03" });
    const salden = new Map<string, number>();
    for (const l of j.entries.flatMap((e) => e.lines)) salden.set(l.account, (salden.get(l.account) ?? 0) + l.debit - l.credit);
    const a = abschluss(
      "SKR03",
      [...salden].map(([account, saldo]) => ({ account, saldo })),
    );
    expect(j.probleme.length > 0 || a.nichtZugeordnet.length === 0).toBe(true);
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
