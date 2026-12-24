import { expect, it } from "vitest";
import { journalFakten } from "./DatevJournalRechnung.tsx";
import { zahllastText } from "./DatevJournalVorschau.tsx";

it("nennt die Richtung im Wort und den Betrag ohne Vorzeichen", () => {
  expect(zahllastText(17_100)).toMatch(/^Zahllast 171,00/);
  expect(zahllastText(-17_100)).toMatch(/^Erstattung 171,00/);
  expect(zahllastText(0)).toMatch(/^0,00/);
});

it("nennt in der Rückfrage, wie viele Fälle des § 13b nur vorgeschlagen sind", () => {
  const buchung = (externalId: string, gebucht = false) => ({ externalId, gebucht, vorschlag: "drittland", fall: "drittland" });
  const vorschau = { rc: [buchung("2031/1"), buchung("2031/2"), buchung("2031/3", true)] };
  const fakten = (faelle: object) =>
    journalFakten({ ergebnis: { jahre: [], umsatzsteuer: [] }, vorschau, faelle } as unknown as Parameters<typeof journalFakten>[0]);
  expect(fakten({ "2031/1": "eu" })).toEqual([{ label: "§ 13b, unveränderte Vorschläge", value: "1" }]);
  expect(fakten({ "2031/1": "eu", "2031/2": "drittland" })).toEqual([]);
});
