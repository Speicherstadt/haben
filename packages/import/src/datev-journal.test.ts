import { kennzahlenAusJournal } from "@haben/core";
import { describe, expect, it } from "vitest";
import { datevBuchungAusArchiv } from "./datev-archiv.ts";
import { datevJournal } from "./datev-journal.ts";
import { problemText } from "./datev-journal-problem.ts";
import { type DatevTestkopf, type DatevTestzeile, datevTestdatei } from "./datev-testdatei.ts";
import { type DatevStack, parseDatevBuchungsstapel } from "./datev.ts";

const stapel = (zeilen: DatevTestzeile[], kopf?: DatevTestkopf) => parseDatevBuchungsstapel(datevTestdatei(zeilen, kopf));
type Optionen = Partial<Parameters<typeof datevJournal>[1]>;
const journal = (s: DatevStack, optionen: Optionen = {}) => datevJournal(s, { kontenrahmen: "SKR03", ...optionen });
const texte = (s: DatevStack, optionen?: Optionen) => journal(s, optionen).probleme.map(problemText);
type Journal = ReturnType<typeof datevJournal>;
const kennzahlen = (j: Journal, kr: "SKR03" | "SKR04" = "SKR03") =>
  kennzahlenAusJournal(
    kr,
    "soll",
    j.entries.map((e) => e.lines),
  );

describe("DATEV-Buchungsstapel als Journal", () => {
  it("teilt die Vorsteuer ab und trägt den Schlüssel an der Bemessungsgrundlage", () => {
    const j = journal(stapel([{ bu: "9", nr: "12" }]));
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
    expect(kennzahlen(j)).toMatchObject({ kz66: 1_900 });
  });

  it("Erlös mit Personenkonto und Automatikkonto: Kz 81 aus der Erlöszeile", () => {
    const j = journal(stapel([{ betrag: "1190,00", sh: "S", konto: "10000", gegen: "8400" }]));
    expect(j.entries[0]!.lines).toEqual([
      { account: "10000", debit: 119_000, credit: 0, taxCode: null },
      { account: "8400", debit: 0, credit: 100_000, taxCode: "USt19" },
      { account: "1776", debit: 0, credit: 19_000, taxCode: "USt19" },
    ]);
    expect(kennzahlen(j)).toMatchObject({ kz81: 100_000, tax81: 19_000 });
  });

  // 119,00 brutto zu 19 % = 100,00 netto; 119,00 zu 7 % = 111,21 netto
  it("Automatik auf beiden Seiten: jede Bemessungsgrundlage mit ihrem eigenen Steuerschlüssel", () => {
    const j = journal(stapel([{ sh: "S", konto: "8400", gegen: "8300" }]));
    expect(kennzahlen(j)).toMatchObject({ kz81: -10_000, tax81: -1_900, kz86: 11_121, tax86: 779 });
  });

  // Sonst gälte sie beim zweiten Import als verändert
  it("dieselbe Buchung bleibt gleich, wenn ein neuer Export eine Zeile davor einfügt", () => {
    const buchung = { bu: "9", nr: "12" };
    const neu = journal(stapel([{ betrag: "10,00", nr: "11" }, buchung]));
    expect(neu.entries[1]).toEqual(journal(stapel([buchung])).entries[0]);
  });

  // § 28 Abs. 1 und 2 UStG: 16 und 5 % statt 19 und 7 %
  it.each<[string, DatevTestzeile]>([
    ["Steuerschlüssel", { bu: "9" }],
    ["Automatikkonto", { gegen: "8400", sh: "S" }],
    ["§ 13b", { gegen: "4964", bu: "511" }],
  ])("lehnt vom 01.07. bis 31.12.2020 ab, was mit den Sätzen von heute gerechnet würde: %s", (_, zeile) => {
    const s = stapel(
      ["3006", "0107", "3112"].map((datum) => ({ ...zeile, datum })),
      { wjBeginn: "20200101" },
    );
    expect(texte(s)).toEqual([expect.stringMatching(/Zeile 4\): .*16 und 5 %/), expect.stringMatching(/Zeile 5/)]);
    // Rechnung vom Januar 2021 über eine Leistung im Dezember 2020
    const januar = stapel([{ ...zeile, datum: "0501" }], { wjBeginn: "20210101" });
    januar.bookings[0]!.raw.Leistungsdatum = "15122020";
    expect(texte(januar)).toHaveLength(1);
    expect(texte(stapel([{ gegen: "1360", datum: "0110" }], { wjBeginn: "20200101" }))).toEqual([]);
  });

  it("lehnt ab, was Haben nicht oder nicht richtig buchen könnte", () => {
    const s = stapel([{ betrag: "500,00", sh: "S", gegen: "9000" }, { bu: "7777" }, { gegen: "100001" }, { wkz: "USD" }, { betrag: "0,00" }, { kost: "K7" }]);
    expect(texte(s)).toEqual(
      ["Saldenvortrag", "Steuer nicht eindeutig", "Personenkonto 100001", "Währung USD", "Betrag 0", "Kostenstellen"].map((grund, i) =>
        expect.stringContaining(`(Zeile ${i + 3}): ${grund}`),
      ),
    );
    expect(texte(stapel([{ betrag: "40,00", sh: "S", konto: "12000", gegen: "90000" }], { sachkontenlaenge: "5" }))).toEqual([
      expect.stringContaining("Saldenvortrag"),
    ]);
    expect(texte(stapel([{}], { skr: "04" }))).toEqual([expect.stringContaining("Kontenrahmen SKR04")]);
  });
});

describe("§ 13b", () => {
  const software = { betrag: "100,00", gegen: "4964" };

  it.each([
    ["506", undefined, "eu"],
    ["0511", undefined, "drittland"],
    ["5511", undefined, "drittland"],
    ["526", undefined, "bau"],
    ["94", "7", "eu"],
    ["94", "3", null],
    ["94", undefined, null],
    ["501", "7", null],
  ])("schlägt den Fall vor: Schlüssel %s, Sachverhalt %s → %s", (bu, sachverhalt, vorschlag) => {
    const j = journal(stapel([{ ...software, bu, sachverhalt, info: { Gegenpartei: "Cloudwerk" } }]));
    expect(j.probleme).toEqual([]);
    expect(j.rc).toMatchObject([{ amount: 10_000, gegenpartei: "Cloudwerk", vorschlag, fall: vorschlag }]);
    // Offen heißt: noch keine Buchung
    expect(j.entries).toHaveLength(vorschlag ? 1 : 0);
  });

  it("rechnet den ermäßigten Schlüssel mit 7 %", () => {
    const j = journal(stapel([{ ...software, bu: "507" }]));
    const steuer = j.entries[0]!.lines.filter((z) => z.debit === 700 || z.credit === 700);
    expect(steuer.map((z) => [z.debit, z.credit])).toEqual(
      expect.arrayContaining([
        [700, 0],
        [0, 700],
      ]),
    );
    expect(kennzahlen(j)).toMatchObject({ kz46: 10_000 });
  });

  it("eine Angabe je Buchung geht vor der je Schlüssel und beide vor dem Vorschlag", () => {
    const s = stapel([
      { ...software, bu: "511", nr: "1" },
      { ...software, betrag: "50,00", bu: "94", nr: "2" },
    ]);
    const j = journal(s, { rc: { schluessel: { "511": "eu", "94": "eu" }, buchungen: { "2025/2": "drittland" } } });
    expect(kennzahlen(j)).toMatchObject({ kz46: 10_000, kz47: 1_900, kz84: 5_000, kz85: 950, kz67: 2_850 });
  });

  it.each([
    ["SKR03", "03", "1200", { "3120": "bau", "3123": "eu", "3125": "drittland", "3151": null }],
    ["SKR04", "04", "1800", { "5920": "bau", "5923": "eu", "5925": "drittland", "5951": null }],
  ] as const)("über ein Automatikkonto ohne Schlüssel (%s)", (kontenrahmen, skr, konto, konten) => {
    const s = stapel(
      Object.keys(konten).map((gegen) => ({ ...software, konto, gegen })),
      { skr },
    );
    const j = journal(s, { kontenrahmen });
    expect(Object.fromEntries(j.rc.map((b) => [b.womit.wert, b.vorschlag]))).toEqual(konten);
    expect(kennzahlen(j, kontenrahmen)).toMatchObject({ kz46: 10_000, kz47: 1_900, kz84: 20_000, kz85: 3_800, kz67: 5_700 });
    const [drittland] = Object.keys(konten).filter((k) => konten[k as keyof typeof konten] === "drittland");
    expect(kennzahlen(journal(s, { kontenrahmen, rc: { konten: { [drittland!]: "eu" } } }), kontenrahmen)).toMatchObject({ kz46: 20_000, kz84: 10_000 });
  });

  // Umsätze nach dem Grunderwerbsteuergesetz: eigene Kennzahlen (Kz 73/74), die Haben nicht bucht
  it("lehnt Schlüssel 521 ab, auch mit Angabe", () => {
    const j = journal(stapel([{ ...software, bu: "521" }]), { rc: { schluessel: { "521": "drittland" } } });
    expect(j.entries).toEqual([]);
    expect(j.probleme).toMatchObject([{ grund: expect.stringContaining("Kz 73/74") }]);
  });

  it("lässt den Fall offen, wenn die Kennung wie eine Eigenschaft von Object heißt", () => {
    const j = journal(stapel([{ ...software, bu: "501", guid: "constructor" }]), { rc: { buchungen: {}, schluessel: {} } });
    expect(j).toMatchObject({ entries: [], rc: [{ externalId: "constructor", fall: null }] });
  });
});

describe("Generalumkehr", () => {
  const original: DatevTestzeile = { bu: "9" };
  const storno: DatevTestzeile = { ...original, sh: "S", gu: "G" };

  // Haben selbst tauscht im Storno Konto und Gegenkonto statt Soll und Haben (datev-export.ts)
  it.each<[string, DatevTestzeile]>([
    ["„G“, Soll und Haben getauscht", storno],
    ["„1“, Konto und Gegenkonto getauscht", { ...original, konto: "4930", gegen: "1200", gu: "1" }],
  ])("hebt die Buchung samt Vorsteuer auf: %s", (_, zeile) => {
    const j = journal(stapel([original, zeile]));
    expect(j.entries[1]).toMatchObject({ description: "Generalumkehr: Buchung", evidence: { generalumkehr: "2025/zeile-3" } });
    const [a, b] = j.entries.map((e) => Object.fromEntries(e.lines.map((z) => [z.account, z.debit - z.credit])));
    expect(a).toEqual({ "1200": -11_900, "4930": 10_000, "1576": 1_900 });
    expect(b).toEqual({ "1200": 11_900, "4930": -10_000, "1576": -1_900 });
  });

  it.each([
    ["ohne die aufgehobene Buchung", [storno]],
    ["zweimal für dieselbe", [original, storno, storno]],
    // Kein Storno mit getauschtem Soll/Haben: lieber melden als raten
    ["auf derselben Seite wie das Original", [original, { ...original, gu: "G" }]],
  ])("ist %s ein Problem", (_, zeilen) => {
    expect(texte(stapel(zeilen))).toEqual([expect.stringContaining("die aufgehobene Buchung fehlt")]);
  });

  it("folgt bei § 13b dem Fall der aufgehobenen Buchung und steht nicht zur Wahl", () => {
    const rechnung: DatevTestzeile = { betrag: "200,00", gegen: "4964", bu: "511" };
    const j = journal(stapel([rechnung, { ...rechnung, sh: "S", gu: "1" }]), { rc: { buchungen: { "2025/zeile-3": "eu" } } });
    expect(j.rc.map((b) => b.externalId)).toEqual(["2025/zeile-3"]);
    expect(j.entries.map((e) => new Set(e.lines.flatMap((z) => z.taxCode ?? [])))).toEqual([new Set(["RC13bEU"]), new Set(["RC13bEU"])]);
  });
});

it("aus dem Archiv halten Betrag 0, Kostenstellen und vorgetragene Salden das Jahr nicht an", () => {
  const s = stapel([{ betrag: "0,00" }, { betrag: "30,00", kost: "K7" }, { sh: "S", gegen: "9000" }]);
  const j = journal(s, { ausArchiv: true, vortragWeglassen: () => true });
  expect(j).toMatchObject({
    probleme: [],
    ausgelassen: [{ art: "betrag0" }, { art: "vortrag" }],
    entries: [{ evidence: { kostenstellen: ["K7"] } }],
  });
  expect(j.kostenstellen).toHaveLength(1);
  const { costCenter1: _1, costCenter2: _2, euVatId: _3, euTaxRate: _4, ...ablage } = s.bookings[1]!;
  expect(datevBuchungAusArchiv(ablage)).toEqual(s.bookings[1]);
});
