import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { previewBuchhaltungsbutlerExport } from "./buchhaltungsbutler/index.ts";
import { datevJournal } from "./datev-journal.ts";
import { problemText } from "./datev-journal-problem.ts";
import { stapelJeWirtschaftsjahr } from "./datev-mehrjahr.ts";
import { parseDatevBuchungsstapel } from "./datev.ts";

// Ein Buchungsstapel über mehrere Wirtschaftsjahre, wie ihn BuchhaltungsButler exportiert; die Daten sind erfunden

interface Zeile {
  /** TTMM */
  datum: string;
  /** Datum Zuord. Steuerperiode, TTMMJJJJ */
  periode?: string;
  nummer: string;
  beleg?: boolean;
}

const TITEL = [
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
  "Beleginfo - Art 3",
  "Beleginfo - Inhalt 3",
  "Datum Zuord. Steuerperiode",
];

function stapel(zeilen: Zeile[], von = "20250101", bis = "20261231", wjBeginn = "20250101"): Uint8Array {
  const kopf = Array.from({ length: 30 }, () => "");
  Object.assign(kopf, { 0: "EXTF", 1: "700", 2: "21", 3: "Buchungsstapel", 4: "12", 12: wjBeginn, 13: "4", 14: von, 15: bis, 21: "EUR", 26: "03" });
  const rows = zeilen.map((z) => [
    ...["119,00", "H", "EUR", "1200", "4930", "9", z.datum, "Bürobedarf", "Buchungsnummer", z.nummer],
    ...(z.beleg ? ["URL", `https://bb.example/${z.nummer}.pdf`, "Umsatzsteuer", "19"] : ["", "", "", ""]),
    z.periode ?? "",
  ]);
  return new TextEncoder().encode([kopf, TITEL, ...rows].map((r) => r.map((f) => `"${f}"`).join(";")).join("\r\n"));
}

const lesen = (bytes: Uint8Array) => parseDatevBuchungsstapel(bytes, { mehrereJahre: true });
const daten = (bytes: Uint8Array) => lesen(bytes).bookings.map((b) => b.date);

const ERSTES: Zeile[] = [
  { datum: "0110", nummer: "1", periode: "01102025", beleg: true },
  { datum: "2812", nummer: "2" },
];
const ZWEITES: Zeile[] = [
  { datum: "501", nummer: "3" },
  { datum: "1402", nummer: "4", periode: "14022026", beleg: true },
  { datum: "0210", nummer: "5" },
];

describe("Belegdatum ohne Jahr in einem Stapel über mehrere Jahre", () => {
  it("nimmt das Jahr aus der Reihenfolge der Zeilen", () => {
    expect(daten(stapel([...ERSTES, ...ZWEITES]))).toEqual(["2025-10-01", "2025-12-28", "2026-01-05", "2026-02-14", "2026-10-02"]);
  });

  it("zählt bei abweichendem Wirtschaftsjahr die Kalenderjahre", () => {
    const zeilen = [
      { datum: "0108", nummer: "1", periode: "01082024" },
      { datum: "0102", nummer: "2", periode: "01022025" },
      { datum: "0109", nummer: "3" },
      { datum: "0103", nummer: "4", periode: "01032026" },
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
      { datum: "0102", nummer: "1", periode: "01022025", beleg: true },
      { datum: "0109", nummer: "2", beleg: true },
      { datum: "0103", nummer: "3", periode: "01032026", beleg: true },
    ];
    const datei = (z: Zeile[]) => stapel(z, "20250101", "20260630", "20240701");
    const pdf = new TextEncoder().encode("%PDF-1.4");
    const zip = (z: Zeile[]) => [
      { name: "export.zip", bytes: zipSync({ "EXTF_Buchungsstapel.csv": datei(z), "Belege/1.pdf": pdf, "Belege/2.pdf": pdf, "Belege/3.pdf": pdf }) },
    ];
    const p = previewBuchhaltungsbutlerExport(zip(zeilen), "SKR03");
    expect(p.jahre.map((j) => [j.dateFrom, j.bookings, j.vouchers, j.withoutReceipt])).toEqual([
      ["2025-01-01", 1, 1, 0],
      ["2025-07-01", 2, 2, 0],
    ]);
    const kennungen = ["2025/1", "2025/2", "2025/3"];
    expect(p.vouchers.map((v) => v.voucher.lexofficeId)).toEqual(kennungen.map((k) => `booking/${k}`));
    expect(datevJournal(lesen(datei(zeilen)), { kontenrahmen: "SKR03" }).entries.map((e) => e.externalId)).toEqual(kennungen);

    const doppelt = zeilen.map((z) => (z.nummer === "3" ? { ...z, nummer: "1" } : z));
    expect(() => previewBuchhaltungsbutlerExport(zip(doppelt), "SKR03")).toThrow(/Buchungsnummer 1 ist doppelt/);
    expect(datevJournal(lesen(datei(doppelt)), { kontenrahmen: "SKR03" }).probleme.map(problemText)).toEqual([expect.stringContaining("2025/1")]);
  });

  it.each<[string, Zeile[], RegExp]>([
    ["einen Stapel ohne Jahreswechsel in den Zeilen", ERSTES, /1 statt 2 Kalenderjahre/],
    ["mehr Rücksprünge als Jahreswechsel", [...ERSTES, ...ZWEITES, { datum: "0101", nummer: "6" }], /3 statt 2 Kalenderjahre/],
    // Unsortiert innerhalb eines Jahres sähe sonst aus wie ein Jahreswechsel
    ["einen Widerspruch zur Steuerperiode", [...ERSTES, { datum: "2712", nummer: "3", periode: "27122025" }], /Zeile 5 nennt 2025/],
    ["ein Jahr, das keine Zeile bestätigt", [...ERSTES, { datum: "0501", nummer: "3" }], /2026 bestätigt keine Zeile/],
    ["den 29.02. in einem Jahr ohne Schalttag", [...ERSTES, { datum: "2902", nummer: "3" }, { datum: "0103", nummer: "4", periode: "01032026" }], /Zeile 5/],
  ])("lehnt %s ab", (_, zeilen, grund) => {
    expect(() => lesen(stapel(zeilen))).toThrow(/ohne Jahr.*ein Wirtschaftsjahr/);
    expect(() => lesen(stapel(zeilen))).toThrow(grund);
  });

  it("teilt auch volle Belegdaten auf, ein Datum außerhalb des Zeitraums zählt zum Rand", () => {
    const zeilen = ["31122024", "01022026", "03042025", "01012028"].map((datum, i) => ({ datum, nummer: String(i) }));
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

  it("wertet eine abweichende Steuerperiode nicht als Belegjahr", () => {
    const zeilen = [...ERSTES, { datum: "0301", nummer: "9", periode: "31122025" }, ...ZWEITES];
    expect(daten(stapel(zeilen))[2]).toBe("2026-01-03");
  });

  it("lässt andere Importe bei der Ablehnung", () => {
    expect(() => parseDatevBuchungsstapel(stapel([...ERSTES, ...ZWEITES]))).toThrow(/ein Wirtschaftsjahr/);
  });
});

describe("Mehrjahresstapel und je Jahr aufgeteilte Stapel", () => {
  const alle = stapel([...ERSTES, ...ZWEITES]);
  const einzeln = [stapel(ERSTES, "20250101", "20251231"), stapel(ZWEITES, "20260101", "20261231", "20260101")];

  it("ergeben dieselben Buchungen fürs Journal", () => {
    const journal = (bytes: Uint8Array) => datevJournal(lesen(bytes), { kontenrahmen: "SKR03" });
    expect(journal(alle).probleme).toEqual([]);
    expect(journal(alle).entries).toEqual(einzeln.flatMap((s) => journal(s).entries));
    expect(journal(alle).entries.map((e) => e.externalId)).toEqual(["2025/1", "2025/2", "2026/3", "2026/4", "2026/5"]);
  });

  it("ergeben dieselben Archivbelege", () => {
    const pdf = new TextEncoder().encode("%PDF-1.4\n%%EOF");
    const vorschau = (datev: Uint8Array, belege: string[]) =>
      previewBuchhaltungsbutlerExport(
        [
          { name: "EXTF_Buchungsstapel.csv", bytes: datev },
          { name: "Belege.zip", bytes: zipSync(Object.fromEntries(belege.map((b) => [`Belege/${b}.pdf`, pdf]))) },
        ],
        "SKR03",
      );
    const zusammen = vorschau(alle, ["1", "4"]);
    expect(zusammen.vouchers.map((v) => v.voucher)).toEqual(
      [...vorschau(einzeln[0]!, ["1"]).vouchers, ...vorschau(einzeln[1]!, ["4"]).vouchers].map((v) => v.voucher),
    );
    expect(zusammen.vouchers.map((v) => v.voucher.lexofficeId)).toEqual(["booking/2025/1", "booking/2026/4"]);
    expect(zusammen.jahre).toEqual([
      { year: 2025, dateFrom: "2025-01-01", dateTo: "2025-12-31", bookings: 2, vouchers: 1, files: 1, withoutReceipt: 1 },
      { year: 2026, dateFrom: "2026-01-01", dateTo: "2026-12-31", bookings: 3, vouchers: 1, files: 1, withoutReceipt: 2 },
    ]);
  });
});
