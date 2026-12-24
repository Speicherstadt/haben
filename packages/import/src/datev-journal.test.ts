import { describe, expect, it } from "vitest";
import { abschluss, kennzahlenAusJournal } from "@haben/core";
import { datevJournal } from "./datev-journal.ts";
import { type DatevProblem, problemText } from "./datev-journal-problem.ts";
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
  gegenpartei?: string;
  sachverhalt?: string;
}

function stapel(zeilen: Zeile[], skr = "03", jahr = "2025"): ReturnType<typeof parseDatevBuchungsstapel> {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, {
    0: "EXTF",
    1: "700",
    2: "21",
    3: "Buchungsstapel",
    4: "12",
    12: `${jahr}0101`,
    13: "4",
    14: `${jahr}0101`,
    15: `${jahr}1231`,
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
    "Beleginfo - Art 2",
    "Beleginfo - Inhalt 2",
    "Sachverhalt L+L",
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
    z.gegenpartei ? "Gegenpartei" : "",
    z.gegenpartei ?? "",
    z.sachverhalt ?? "",
  ]);
  const text = [kopf, titel, ...rows].map((r) => r.map((f) => `"${f}"`).join(";")).join("\r\n");
  return parseDatevBuchungsstapel(new TextEncoder().encode(text));
}

const texte = ({ probleme }: { probleme: DatevProblem[] }) => probleme.map(problemText);
const zeilenOhneNull = (j: ReturnType<typeof datevJournal>) => j.entries.map((e) => e.lines);

describe("DATEV-Buchungsstapel als Journal", () => {
  it("teilt die Vorsteuer ab und trägt den Schlüssel an der Bemessungsgrundlage", () => {
    const j = datevJournal(stapel([{ betrag: "119,00", konto: "1200", gegen: "4930", bu: "9", nummer: "12" }]), { kontenrahmen: "SKR03" });
    expect(texte(j)).toEqual([]);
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

  it.each([
    ["506", undefined, "eu"],
    ["507", undefined, "eu"],
    ["0506", undefined, "eu"],
    ["511", undefined, "drittland"],
    ["512", undefined, "drittland"],
    ["5511", undefined, "drittland"],
    ["94", "7", "eu"],
    ["91", "7", "eu"],
    ["94", "3", null],
    ["94", undefined, null],
    ["501", "7", null],
    ["502", undefined, null],
  ])("schlägt den Fall des § 13b vor: Schlüssel %s, Sachverhalt %s → %s", (bu, sachverhalt, vorschlag) => {
    const j = datevJournal(stapel([{ betrag: "100,00", konto: "1200", gegen: "4964", bu, sachverhalt, nummer: "1", gegenpartei: "Cloudwerk" }]), {
      kontenrahmen: "SKR03",
    });
    expect(texte(j)).toEqual([]);
    expect(j.rc).toEqual([expect.objectContaining({ externalId: "2025/1", amount: 10_000, gegenpartei: "Cloudwerk", vorschlag, fall: vorschlag })]);
    // Offen heißt: noch keine Buchung
    expect(j.entries).toHaveLength(vorschlag ? 1 : 0);
  });

  it("eine Angabe je Buchung geht vor der je Schlüssel und beide vor dem Vorschlag", () => {
    const s = stapel([
      { betrag: "100,00", konto: "1200", gegen: "4964", bu: "511", nummer: "1" },
      { betrag: "50,00", konto: "1200", gegen: "4964", bu: "94", nummer: "2" },
    ]);
    const j = datevJournal(s, { kontenrahmen: "SKR03", rc: { schluessel: { "511": "eu", "94": "eu" }, buchungen: { "2025/2": "drittland" } } });
    expect(texte(j)).toEqual([]);
    expect(kennzahlenAusJournal("SKR03", "soll", zeilenOhneNull(j))).toMatchObject({ kz46: 10_000, kz47: 1_900, kz84: 5_000, kz85: 950, kz67: 2_850 });
  });

  it.each([
    ["SKR03", "03", "1200", "3125"],
    ["SKR04", "04", "1800", "5925"],
  ] as const)("§ 13b über ein Automatikkonto ohne Schlüssel (%s)", (kontenrahmen, skr, bank, konto) => {
    const s = stapel([{ betrag: "100,00", konto: bank, gegen: konto, nummer: "3" }], skr);
    const j = datevJournal(s, { kontenrahmen });
    expect(j.rc).toMatchObject([{ womit: { art: "konto", wert: konto }, vorschlag: "drittland" }]);
    expect(kennzahlenAusJournal(kontenrahmen, "soll", zeilenOhneNull(j))).toMatchObject({ kz84: 10_000, kz85: 1_900, kz67: 1_900 });
    const eu = datevJournal(s, { kontenrahmen, rc: { konten: { [konto]: "eu" } } });
    expect(kennzahlenAusJournal(kontenrahmen, "soll", zeilenOhneNull(eu))).toMatchObject({ kz46: 10_000, kz47: 1_900 });
  });

  // Nr. 3 des § 13b Abs. 2 (Umsätze nach dem Grunderwerbsteuergesetz) hat eigene Kennzahlen (Kz 73/74), die Haben nicht bucht
  it.each(["521", "522"])("lehnt Schlüssel %s ab, auch mit Angabe", (bu) => {
    const s = stapel([{ betrag: "100,00", konto: "1200", gegen: "4964", bu, nummer: "1" }]);
    const j = datevJournal(s, { kontenrahmen: "SKR03", rc: { schluessel: { [bu]: "drittland" } } });
    expect(j.entries).toEqual([]);
    expect(texte(j)).toEqual([expect.stringMatching(new RegExp(`^Buchung 2025/1 \\(Zeile 3\\): Schlüssel ${bu} .*Grunderwerbsteuergesetz.*Kz 73/74`))]);
  });

  it.each("516 526 531 536 541 546 551 556 561 566 571".split(" "))("bucht Schlüssel %s und den ermäßigten in Kz 84/85, nicht als Drittland", (bu) => {
    const [voll, ermaessigt] = [bu, String(Number(bu) + 1)];
    const zeile = { betrag: "100,00", konto: "1200", gegen: "4964" };
    const j = datevJournal(
      stapel([
        { ...zeile, bu: voll, nummer: "1" },
        { ...zeile, bu: ermaessigt, nummer: "2" },
      ]),
      { kontenrahmen: "SKR03" },
    );
    expect(texte(j)).toEqual([]);
    expect(j.rc.map((b) => b.fall)).toEqual(["bau", "bau"]);
    expect(new Set(j.entries.flatMap((e) => e.lines.flatMap((z) => z.taxCode ?? [])))).toEqual(new Set(["RC13bInland"]));
    expect(kennzahlenAusJournal("SKR03", "soll", zeilenOhneNull(j))).toMatchObject({ kz46: 0, kz84: 20_000, kz85: 2_600, kz67: 2_600 });
  });

  // Bezeichnungen der Konten: DATEV-Kontenrahmen SKR 03 und SKR 04, gültig für 2026 (Art.-Nr. 11174 und 11175)
  it.each([
    ["SKR03", "03", "1200", { "3110": "bau", "3120": "bau", "3113": "eu", "3123": "eu", "3115": "drittland", "3126": "drittland", "3151": null }],
    ["SKR04", "04", "1800", { "5910": "bau", "5921": "bau", "5913": "eu", "5923": "eu", "5915": "drittland", "5925": "drittland", "5951": null }],
  ] as const)("schlägt den Fall nach dem Automatikkonto vor (%s)", (kontenrahmen, skr, bank, konten) => {
    const zeilen = Object.keys(konten).map((gegen) => ({ betrag: "100,00", konto: bank, gegen, nummer: gegen }));
    const j = datevJournal(stapel(zeilen, skr), { kontenrahmen });
    expect(Object.fromEntries(j.rc.map((b) => [b.womit.wert, b.vorschlag]))).toEqual(konten);
  });

  // § 28 Abs. 1 und 2 UStG: 16 und 5 % statt 19 und 7 %
  it.each([
    ["Steuerschlüssel", { konto: "1200", gegen: "4930", bu: "9" }],
    ["Automatikkonto", { konto: "1200", gegen: "8400", sh: "S" }],
    ["§ 13b", { konto: "1200", gegen: "4964", bu: "511" }],
  ] as const)("lehnt vom 01.07. bis 31.12.2020 ab, was mit den Sätzen von heute gerechnet würde: %s", (_, zeile) => {
    const tage = ["3006", "0107", "3112"];
    const s = stapel(
      tage.map((datum, i) => ({ betrag: "119,00", ...zeile, datum, nummer: String(i + 1) })),
      "03",
      "2020",
    );
    const j = datevJournal(s, { kontenrahmen: "SKR03" });
    expect(texte(j)).toEqual([
      expect.stringMatching(/^Buchung 2020\/2 \(Zeile 4\): .*16 und 5 %.*§ 28/),
      expect.stringMatching(/^Buchung 2020\/3 \(Zeile 5\)/),
    ]);
    // Rechnung vom Januar 2021 über eine Leistung im Dezember 2020
    const januar = stapel([{ betrag: "119,00", ...zeile, datum: "0501", nummer: "4" }], "03", "2021");
    januar.bookings[0]!.raw.Leistungsdatum = "15122020";
    expect(texte(datevJournal(januar, { kontenrahmen: "SKR03" }))).toEqual([expect.stringMatching(/^Buchung 2021\/4/)]);
    const ohneSteuer = stapel([{ betrag: "119,00", konto: "1200", gegen: "1360", datum: "0110", nummer: "1" }], "03", "2020");
    expect(texte(datevJournal(ohneSteuer, { kontenrahmen: "SKR03" }))).toEqual([]);
  });

  // Umbuchung zwischen zwei Erlöskonten mit Automatik (8400 mit 19 %, 8300 mit 7 %): DATEV teilt auf beiden Seiten ab, jede
  // Bemessungsgrundlage gehört in die Kennzahl ihres Satzes. 119,00 brutto zu 19 % = 100,00 netto; 119,00 zu 7 % = 111,21 netto.
  it("Automatik auf beiden Seiten: jede Bemessungsgrundlage mit ihrem eigenen Steuerschlüssel", () => {
    const j = datevJournal(stapel([{ betrag: "119,00", sh: "S", konto: "8400", gegen: "8300", nummer: "7" }]), { kontenrahmen: "SKR03" });
    expect(texte(j)).toEqual([]);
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
    expect(texte(j)).toEqual([
      "Buchung 2025/1 (Zeile 3): Saldenvortrag; den bucht die Eröffnung in Haben.",
      "Buchung 2025/2 (Zeile 4): Steuer nicht eindeutig (Steuerschlüssel 7777).",
    ]);
  });

  it("lässt den Fall des § 13b offen, wenn die Kennung wie eine Eigenschaft von Object heißt", () => {
    const s = stapel([{ betrag: "75,00", konto: "1200", gegen: "4964", bu: "501" }]);
    const bookings = s.bookings.map((b) => ({ ...b, raw: { ...b.raw, "Buchungs GUID": "constructor" } }));
    const j = datevJournal({ ...s, bookings }, { kontenrahmen: "SKR03", rc: { buchungen: {}, schluessel: {} } });
    expect(j).toMatchObject({ entries: [], rc: [{ externalId: "constructor", fall: null }], probleme: [] });
  });

  it("lehnt einen Stapel in einem anderen Kontenrahmen ab", () => {
    expect(texte(datevJournal(stapel([{ betrag: "1,00", konto: "1800", gegen: "6815" }], "04"), { kontenrahmen: "SKR03" }))).toEqual([
      "Der Stapel ist im Kontenrahmen SKR04, eingestellt ist SKR03.",
    ]);
  });
});
