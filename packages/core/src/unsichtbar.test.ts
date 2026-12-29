import { expect, it } from "vitest";
import { ustIdVergleichbar } from "./lieferant.ts";
import { ohneUnsichtbares } from "./unsichtbar.ts";

it.each(["\u034f", "\u115f", "\u17b4", "\u180b", "\u2800", "\u3164", "\ufe0f", "\uffa0", "\u{e0100}"])("%j zählt beim Vergleich nicht", (zeichen) => {
  expect(ohneUnsichtbares(`RE${zeichen}1`)).toBe("RE1");
  expect(ustIdVergleichbar(`DE123${zeichen}456789`)).toBe("DE123456789");
});

it.each(["\u0001", "\u0008", "\u000e", "\u001f", "\u007f", "\u0085", "\u009f"])("das Steuerzeichen %j zählt beim Vergleich nicht", (zeichen) => {
  expect(ohneUnsichtbares(`RE${zeichen}1`)).toBe("RE1");
  expect(ustIdVergleichbar(`DE123${zeichen}456789`)).toBe("DE123456789");
});

it("lässt normalen Text samt Leerzeichen, Tab und Zeilenumbruch unverändert", () => {
  const text = "Müller & Söhne 100 € \u00a0\tZeile\r\nzwei\v\f";
  expect(ohneUnsichtbares(text)).toBe(text);
});
