import { describe, expect, it } from "vitest";
import { lohnVermerkeFehler, type VermerkZeile } from "./lohn-vermerke-pruefung.ts";

const gesetzt = (zeilen: VermerkZeile[]) => Object.fromEntries(Object.entries(lohnVermerkeFehler(zeilen)).filter(([, f]) => f !== null));

describe("Prüfung der Vermerke „kein Lohn in Haben“", () => {
  it("nimmt geordnete und ungeordnete Zeiträume ohne Überschneidung an", () => {
    expect(
      gesetzt([
        { von: "2026-07", bis: "", offen: true, grund: "extern" },
        { von: "2026-03", bis: "2026-04", offen: false, grund: "ruhend" },
      ]),
    ).toEqual({});
  });

  it("meldet fehlende Monate und ein Ende vor dem Beginn am Feld", () => {
    expect(
      gesetzt([
        { von: "", bis: "", offen: false, grund: "ruhend" },
        { von: "2026-05", bis: "2026-04", offen: false, grund: "ruhend" },
      ]),
    ).toEqual({
      "0.von": "Von fehlt.",
      "0.bis": "Bis fehlt.",
      "1.bis": "Bis darf nicht vor dem Beginn liegen.",
    });
  });

  it("meldet eine Überschneidung am späteren Zeitraum, auch nach einem ohne Ende", () => {
    expect(
      gesetzt([
        { von: "2026-03", bis: "2026-04", offen: false, grund: "ruhend" },
        { von: "2026-01", bis: "", offen: true, grund: "extern" },
      ]),
    ).toEqual({ "0.von": "Zeitraum 1 überschneidet sich mit Zeitraum 2." });
    expect(
      gesetzt([
        { von: "2026-03", bis: "2026-04", offen: false, grund: "ruhend" },
        { von: "2026-04", bis: "2026-06", offen: false, grund: "extern" },
      ]),
    ).toEqual({ "1.von": "Zeitraum 2 überschneidet sich mit Zeitraum 1." });
  });
});
