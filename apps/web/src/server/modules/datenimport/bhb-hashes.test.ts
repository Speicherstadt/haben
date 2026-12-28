import { expect, it } from "vitest";
import { datevPaket } from "./datev-paket.ts";
import { type BhbZeile, bhbStapel } from "./datev-teststapel.ts";
import { importPayloadHash } from "./external-import.ts";

/** Ändert sich Kennung oder Inhalt, meldet ein zweiter Import derselben Buchungen sie als verändert statt als schon übernommen */
const ZEILEN: BhbZeile[] = [
  { nr: 1, datum: "2025-01-10", betrag: "200,00", gegen: "4964", bu: "511", gegenpartei: "Cloudwerk Inc." },
  { nr: 2, datum: "2025-02-14", betrag: "100,00", gegen: "4964", bu: "94", sachverhalt: "7", gegenpartei: "Nordic Apps Oy" },
  { nr: 3, datum: "2025-03-03", betrag: "60,00", gegen: "3125", gegenpartei: "Emerald Software Ltd." },
];

it("Buchungen nach § 13b behalten Kennung und Prüfsumme", () => {
  const { paket } = datevPaket(bhbStapel(ZEILEN), "BuchhaltungsButler", { schluessel: { "511": "eu", "94": "drittland" }, konten: { "3125": "eu" } }, "SKR03");
  expect(paket.entries.map((entry) => [entry.externalId, importPayloadHash({ version: 2, kontenrahmen: "SKR03", entry })])).toEqual([
    ["2025/1", "dfa01b0ce351c3123f5d55c926379e7d4cf0187c371937825284cc904ce1719f"],
    ["2025/2", "ecc0b127ac73e0a0ee7cf1e191a777b26dbed730e4d895df3aa53136cd93f54f"],
    ["2025/3", "048d5aa45bec60c24c73480341398c50220d6d9353f33e539d7c5e565e7804ea"],
  ]);
});
