import { expect, it } from "vitest";
import { zahllastText } from "./DatevJournalVorschau.tsx";

it("nennt die Richtung im Wort und den Betrag ohne Vorzeichen", () => {
  expect(zahllastText(17_100)).toMatch(/^Zahllast 171,00/);
  expect(zahllastText(-17_100)).toMatch(/^Erstattung 171,00/);
  expect(zahllastText(0)).toMatch(/^0,00/);
});
