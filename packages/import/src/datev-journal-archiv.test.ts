import { kennzahlenAusJournal } from "@haben/core";
import { describe, expect, it } from "vitest";
import { datevBuchungAusArchiv } from "./datev-archiv.ts";
import { datevJournal } from "./datev-journal.ts";
import { parseDatevBuchungsstapel, type DatevStack } from "./datev.ts";

// Stapel anderer Programme: Generalumkehr, Saldenvorträge und was im Archiv nicht neu exportiert werden kann; Beträge erfunden

const TITEL = [
  "Umsatz (ohne Soll/Haben-Kz)",
  "Soll/Haben-Kennzeichen",
  "WKZ Umsatz",
  "Konto",
  "Gegenkonto (ohne BU-Schlüssel)",
  "BU-Schlüssel",
  "Belegdatum",
  "Buchungstext",
  "KOST1 - Kostenstelle",
  "Generalumkehr (GU)",
];
type Zeile = [betrag: string, sh: "S" | "H", konto: string, gegen: string, bu?: string, kost?: string, gu?: string, wkz?: string];

function stapel(zeilen: Zeile[], { laenge = "4", guTitel = "Generalumkehr (GU)" } = {}): DatevStack {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, {
    0: "EXTF",
    1: "700",
    2: "21",
    3: "Buchungsstapel",
    4: "12",
    12: "20250101",
    13: laenge,
    14: "20250101",
    15: "20251231",
    21: "EUR",
    26: "03",
  });
  const rows = zeilen.map(([betrag, sh, konto, gegen, bu = "", kost = "", gu = "", wkz = "EUR"]) => [
    betrag,
    sh,
    wkz,
    konto,
    gegen,
    bu,
    "1503",
    "Text",
    kost,
    gu,
  ]);
  const titel = TITEL.map((t) => (t === "Generalumkehr (GU)" ? guTitel : t));
  return parseDatevBuchungsstapel(new TextEncoder().encode([kopf, titel, ...rows].map((r) => r.map((f) => `"${f}"`).join(";")).join("\r\n")));
}
const SKR03 = { kontenrahmen: "SKR03" } as const;
const gruende = (s: DatevStack, optionen = {}) => datevJournal(s, { ...SKR03, ...optionen }).probleme.map((p) => p.grund);

describe("Generalumkehr im DATEV-Stapel", () => {
  const original: Zeile = ["119,00", "H", "1200", "4930", "9"];
  const storno = (gu: string): Zeile => ["119,00", "S", "1200", "4930", "9", "", gu];

  it.each([
    ["1", "Generalumkehr (GU)"],
    ["G", "Generalumkehr (GU)"],
    ["G", "Generalumkehr"],
  ])("„%s“ unter „%s“ hebt die Buchung samt Vorsteuer auf", (gu, guTitel) => {
    const j = datevJournal(stapel([original, storno(gu)], { guTitel }), SKR03);
    expect(j.probleme).toEqual([]);
    expect(j.entries[1]).toMatchObject({ description: "Generalumkehr: Text", evidence: { generalumkehr: "2025/zeile-3" } });
    const salden = new Map<string, number>();
    for (const z of j.entries.flatMap((e) => e.lines)) salden.set(z.account, (salden.get(z.account) ?? 0) + z.debit - z.credit);
    expect([...salden.values()]).toEqual([0, 0, 0]);
    expect(
      kennzahlenAusJournal(
        "SKR03",
        "soll",
        j.entries.map((e) => e.lines),
      ).kz66 ?? 0,
    ).toBe(0);
  });

  it("hebt die Buchung auch auf, wenn Konto und Gegenkonto getauscht sind statt Soll und Haben", () => {
    // So schreibt Haben den Storno selbst (datev-export.ts); 119 € H 1200 an 4930 ist dasselbe wie 119 € S 4930 an 1200
    const j = datevJournal(
      stapel([
        ["119,00", "H", "1200", "4930", "9"],
        ["119,00", "H", "4930", "1200", "9", "", "1"],
      ]),
      SKR03,
    );
    expect(j.probleme).toEqual([]);
    const [a, b] = j.entries.map((e) => Object.fromEntries(e.lines.map((z) => [z.account, z.debit - z.credit])));
    expect(a).toEqual({ "1200": -11_900, "4930": 10_000, "1576": 1_900 });
    expect(b).toEqual({ "1200": 11_900, "4930": -10_000, "1576": -1_900 });
  });

  it("schickt aus dem Archiv nicht in ein anderes Jahr: Die aufgehobene Buchung trägt denselben Tag", () => {
    const [problem] = datevJournal(stapel([storno("G")]), { ...SKR03, ausArchiv: true }).probleme;
    expect(problem!.abhilfe).toBe("Lass dieses Jahr im Archiv und buche erst die Jahre danach.");
  });

  it("ohne die aufgehobene Buchung, oder zweimal für dieselbe, ist sie ein Problem", () => {
    const fehlt = "Generalumkehr, aber die aufgehobene Buchung fehlt in der Auswahl.";
    expect(gruende(stapel([storno("G")]))).toEqual([fehlt]);
    expect(gruende(stapel([original, storno("G"), storno("G")]))).toEqual([fehlt]);
    // Dieselbe Seite wie das Original ist kein Storno mit getauschtem Soll/Haben: lieber melden als raten
    expect(gruende(stapel([original, [...original.slice(0, 5), "", "G"] as unknown as Zeile]))).toEqual([fehlt]);
  });

  it("folgt bei § 13b dem Fall der aufgehobenen Buchung und steht nicht zur Wahl", () => {
    const s = stapel([
      ["200,00", "H", "1200", "4964", "511"],
      ["200,00", "S", "1200", "4964", "511", "", "1"],
    ]);
    const j = datevJournal(s, { ...SKR03, rc: { buchungen: { "2025/zeile-3": "eu" } } });
    expect(j.rc.map((b) => b.externalId)).toEqual(["2025/zeile-3"]);
    expect(j.entries.map((e) => new Set(e.lines.flatMap((z) => z.taxCode ?? [])))).toEqual([new Set(["RC13bEU"]), new Set(["RC13bEU"])]);
  });
});

describe("Stapel aus dem Archiv", () => {
  it("nennt alle Probleme mit Betrag, Text und Abhilfe auf einmal", () => {
    const s = stapel([
      ["10,00", "H", "1200", "4930", "7777"],
      ["20,00", "H", "1200", "4930", "", "", "", "USD"],
      ["30,00", "H", "1200", "4930"],
      ["40,00", "S", "1200", "9000"],
    ]);
    const { probleme } = datevJournal(s, { ...SKR03, ausArchiv: true });
    expect(probleme.map((p) => p.buchung?.zeile)).toEqual([3, 4, 6]);
    expect(probleme[0]).toMatchObject({ buchung: { amount: 1_000, date: "2025-03-15", text: "Text" } });
    // Das Archiv nimmt keinen korrigierten Export desselben Zeitraums an
    expect(probleme.slice(0, 2).map((p) => p.abhilfe)).toEqual(Array(2).fill("Lass dieses Jahr im Archiv und buche erst die Jahre danach."));
    expect(datevJournal(s, SKR03).probleme[0]!.abhilfe).toContain("Steuerberatung");
  });

  it("Betrag 0 und Kostenstellen halten das Jahr nur ohne Archiv an", () => {
    const s = stapel([
      ["0,00", "H", "1200", "4930"],
      ["30,00", "H", "1200", "4930", "", "K7"],
    ]);
    expect(gruende(s)).toEqual(["Betrag 0.", "Kostenstellen übernimmt der Import nicht."]);
    const j = datevJournal(s, { ...SKR03, ausArchiv: true });
    expect(j.probleme).toEqual([]);
    expect(j.ausgelassen).toMatchObject([{ art: "betrag0", buchung: { row: 3 } }]);
    expect(j.entries).toMatchObject([{ evidence: { kostenstellen: ["K7"] } }]);
    expect(j.kostenstellen).toHaveLength(1);
  });

  it("erkennt Saldenvorträge auch bei Sachkontenlänge 5", () => {
    const s = stapel([["40,00", "S", "12000", "90000"]], { laenge: "5" });
    expect(gruende(s)).toEqual(["Saldenvortrag; den bucht die Eröffnung in Haben."]);
    expect(datevJournal(s, { ...SKR03, vortragWeglassen: () => true })).toMatchObject({ entries: [], probleme: [], ausgelassen: [{ art: "vortrag" }] });
  });

  it("die Ablage ergibt dieselbe Buchung wie die Datei", () => {
    const [b] = stapel([["30,00", "H", "1200", "4930", "", "K7"]]).bookings;
    const { costCenter1, costCenter2, euVatId, euTaxRate, ...ablage } = b!;
    expect(datevBuchungAusArchiv(ablage)).toEqual(b);
    expect([costCenter1, costCenter2, euVatId, euTaxRate]).toEqual(["K7", "", "", null]);
  });
});
