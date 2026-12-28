import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { previewBuchhaltungsbutlerExport } from "./buchhaltungsbutler/index.ts";
import { datevJournal } from "./datev-journal.ts";
import { problemText } from "./datev-journal-problem.ts";
import { stapelJeWirtschaftsjahr } from "./datev-mehrjahr.ts";
import { type DatevTestzeile, datevTestdatei, TEST_PDF as PDF } from "./datev-testdatei.ts";
import { parseDatevBuchungsstapel } from "./datev.ts";

// Ein Buchungsstapel über mehrere Wirtschaftsjahre, wie ihn BuchhaltungsButler exportiert; die Daten sind erfunden

const BELEG = { URL: "https://bb.example/beleg.pdf" };
const stapel = (zeilen: DatevTestzeile[], von = "20250101", bis = "20261231", wjBeginn = "20250101") =>
  datevTestdatei(
    zeilen.map((z) => ({ bu: "9", ...z })),
    { von, bis, wjBeginn },
  );

const lesen = (bytes: Uint8Array) => parseDatevBuchungsstapel(bytes, { mehrereJahre: true });

const ERSTES: DatevTestzeile[] = [
  { datum: "0110", nr: "1", periode: "01102025", info: BELEG },
  { datum: "2812", nr: "2" },
];
const ZWEITES: DatevTestzeile[] = [
  { datum: "501", nr: "3" },
  { datum: "1402", nr: "4", periode: "14022026", info: BELEG },
  { datum: "0210", nr: "5" },
];

describe("Belegdatum ohne Jahr in einem Stapel über mehrere Jahre", () => {
  it("nimmt das Jahr aus der Reihenfolge der Zeilen, nicht aus einer abweichenden Steuerperiode, und nur, wenn der Aufrufer es will", () => {
    const bytes = stapel([...ERSTES, { datum: "0301", nr: "9", periode: "31122025" }, ...ZWEITES]);
    expect(lesen(bytes).bookings.map((b) => b.date)).toEqual(["2025-10-01", "2025-12-28", "2026-01-03", "2026-01-05", "2026-02-14", "2026-10-02"]);
    expect(() => parseDatevBuchungsstapel(bytes)).toThrow(/ein Wirtschaftsjahr/);
  });

  it("zählt bei abweichendem Wirtschaftsjahr die Kalenderjahre", () => {
    const zeilen = [
      { datum: "0108", nr: "1", periode: "01082024" },
      { datum: "0102", nr: "2", periode: "01022025" },
      { datum: "0109", nr: "3" },
      { datum: "0103", nr: "4", periode: "01032026" },
    ];
    const stack = lesen(stapel(zeilen, "20240701", "20260630", "20240701"));
    expect(stack.bookings.map((b) => b.date)).toEqual(["2024-08-01", "2025-02-01", "2025-09-01", "2026-03-01"]);
    expect(stapelJeWirtschaftsjahr(stack).map((j) => [j.jahr, j.dateFrom, j.dateTo, j.bookings.length])).toEqual([
      [2024, "2024-07-01", "2025-06-30", 2],
      [2025, "2025-07-01", "2026-06-30", 2],
    ]);
  });

  it("zählt jeden Beleg einmal, wenn zwei Wirtschaftsjahre im selben Kalenderjahr beginnen, und lässt keine Kennung doppelt zu", () => {
    const zeilen = [
      { datum: "0102", nr: "1", periode: "01022025", info: BELEG },
      { datum: "0109", nr: "2", info: BELEG },
      { datum: "0103", nr: "3", periode: "01032026", info: BELEG },
    ];
    const datei = (z: DatevTestzeile[]) => stapel(z, "20250101", "20260630", "20240701");
    const zip = (z: DatevTestzeile[]) => [
      { name: "export.zip", bytes: zipSync({ "EXTF_Buchungsstapel.csv": datei(z), "Belege/1.pdf": PDF, "Belege/2.pdf": PDF, "Belege/3.pdf": PDF }) },
    ];
    const p = previewBuchhaltungsbutlerExport(zip(zeilen), "SKR03");
    expect(p.jahre.map((j) => [j.dateFrom, j.bookings, j.vouchers, j.withoutReceipt])).toEqual([
      ["2025-01-01", 1, 1, 0],
      ["2025-07-01", 2, 2, 0],
    ]);
    const kennungen = ["2025/1", "2025/2", "2025/3"];
    expect(p.vouchers.map((v) => v.voucher.lexofficeId)).toEqual(kennungen.map((k) => `booking/${k}`));
    expect(datevJournal(lesen(datei(zeilen)), { kontenrahmen: "SKR03" }).entries.map((e) => e.externalId)).toEqual(kennungen);

    const doppelt = zeilen.map((z) => (z.nr === "3" ? { ...z, nr: "1" } : z));
    expect(() => previewBuchhaltungsbutlerExport(zip(doppelt), "SKR03")).toThrow(/Buchungsnummer 1 ist doppelt/);
    expect(datevJournal(lesen(datei(doppelt)), { kontenrahmen: "SKR03" }).probleme.map(problemText)).toEqual([expect.stringContaining("2025/1")]);
  });

  it.each<[string, DatevTestzeile[], RegExp]>([
    ["einen Stapel ohne Jahreswechsel in den Zeilen", ERSTES, /1 statt 2 Kalenderjahre/],
    // Unsortiert innerhalb eines Jahres sähe sonst aus wie ein Jahreswechsel
    ["einen Widerspruch zur Steuerperiode", [...ERSTES, { datum: "2712", nr: "3", periode: "27122025" }], /Zeile 5 nennt 2025/],
    ["ein Jahr, das keine Zeile bestätigt", [...ERSTES, { datum: "0501", nr: "3" }], /2026 bestätigt keine Zeile/],
  ])("lehnt %s ab", (_, zeilen, grund) => {
    expect(() => lesen(stapel(zeilen))).toThrow(/ohne Jahr.*ein Wirtschaftsjahr/);
    expect(() => lesen(stapel(zeilen))).toThrow(grund);
  });

  it("teilt auch volle Belegdaten auf, ein Datum außerhalb des Zeitraums zählt zum Rand", () => {
    const zeilen = ["31122024", "01022026", "03042025", "01012028"].map((datum, i) => ({ datum, nr: String(i) }));
    const jahre = stapelJeWirtschaftsjahr(lesen(stapel(zeilen, "20250101", "20271231")));
    expect(jahre.map((j) => [j.jahr, j.bookings.map((b) => b.date)])).toEqual([
      [2025, ["2024-12-31", "2025-04-03"]],
      [2026, ["2026-02-01"]],
      [2027, ["2028-01-01"]],
    ]);
  });

  it("lehnt ein Datum außerhalb von Datum vom/bis ab", () => {
    expect(() => lesen(stapel([...ERSTES, ...ZWEITES], "20251101"))).toThrow(/Zeile 3.*außerhalb/);
  });
});

it("ein Mehrjahresstapel ergibt dieselben Buchungen fürs Journal wie je Jahr aufgeteilte Stapel", () => {
  const journal = (bytes: Uint8Array) => datevJournal(lesen(bytes), { kontenrahmen: "SKR03" });
  const alle = journal(stapel([...ERSTES, ...ZWEITES]));
  expect(alle.probleme).toEqual([]);
  expect(alle.entries.map((e) => e.externalId)).toEqual(["2025/1", "2025/2", "2026/3", "2026/4", "2026/5"]);
  const einzeln = [stapel(ERSTES, "20250101", "20251231"), stapel(ZWEITES, "20260101", "20261231", "20260101")];
  expect(alle.entries).toEqual(einzeln.flatMap((s) => journal(s).entries));
});
