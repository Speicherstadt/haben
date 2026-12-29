import { expect, it } from "vitest";
import { ustIdVergleichbar } from "./lieferant.ts";
import { ohneUnsichtbares } from "./unsichtbar.ts";

it.each(["\u034f", "\u115f", "\u17b4", "\u180b", "\u2800", "\u3164", "\ufe0f", "\uffa0", "\u{e0100}"])("%j zählt beim Vergleich nicht", (zeichen) => {
  expect(ohneUnsichtbares(`RE${zeichen}1`)).toBe("RE1");
  expect(ustIdVergleichbar(`DE123${zeichen}456789`)).toBe("DE123456789");
});
