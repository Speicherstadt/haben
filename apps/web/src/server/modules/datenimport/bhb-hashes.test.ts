import { describe, expect, it } from "vitest";
import { type BHB_KONTEN, type BhbZeile, bhbStapel } from "./bhb-testexport.ts";
import { datevPaket } from "./datev-paket.ts";
import { importPayloadHash } from "./external-import.ts";

/*
 * Festgehalten vor der ersten Änderung nach dem Freigeben des Buchens: Ändert sich Kennung oder Inhalt, meldet ein zweiter
 * Import derselben Buchungen sie als verändert statt als schon übernommen.
 */
const ZEILEN: BhbZeile[] = [
  { nr: 1, datum: "2025-01-10", betrag: "200,00", gegen: "4964", bu: "511", gegenpartei: "Cloudwerk Inc." },
  { nr: 2, datum: "2025-02-14", betrag: "100,00", gegen: "4964", bu: "94", sachverhalt: "7", gegenpartei: "Nordic Apps Oy" },
  { nr: 3, datum: "2025-03-03", betrag: "60,00", gegen: "3125", gegenpartei: "Emerald Software Ltd." },
];
const KR: keyof typeof BHB_KONTEN = "SKR03";

const ERWARTET: Record<"eu" | "drittland", string[][]> = {
  eu: [
    ["2025/1", "dfa01b0ce351c3123f5d55c926379e7d4cf0187c371937825284cc904ce1719f"],
    ["2025/2", "f59e81501ca99beb65b4bca98fe41e78d79f1ab3ffc6b3528eee4b9e085d2f7a"],
    ["2025/3", "048d5aa45bec60c24c73480341398c50220d6d9353f33e539d7c5e565e7804ea"],
  ],
  drittland: [
    ["2025/1", "3e7012a3b5f0727f66e63529dea1dc34829fc0e3d075387ae9ae24b1ce95f94a"],
    ["2025/2", "ecc0b127ac73e0a0ee7cf1e191a777b26dbed730e4d895df3aa53136cd93f54f"],
    ["2025/3", "503b55576e362b524d3552b3368f8465c17d7ecfdc1ccc5ca71644b14dc89dc9"],
  ],
};

describe("Buchungen nach § 13b behalten Kennung und Prüfsumme", () => {
  it.each(["eu", "drittland"] as const)("Schlüssel 511 und 94, Konto 3125 als %s", (fall) => {
    const { paket } = datevPaket(bhbStapel(KR, ZEILEN), "BuchhaltungsButler", { schluessel: { "511": fall, "94": fall }, konten: { "3125": fall } }, KR);
    const summen = paket.entries.map((entry) => [entry.externalId, importPayloadHash({ version: 2, kontenrahmen: KR, entry })]);
    expect(summen).toEqual(ERWARTET[fall]);
  });
});
