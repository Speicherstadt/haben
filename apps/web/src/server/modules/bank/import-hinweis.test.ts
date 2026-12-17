import { describe, expect, it } from "vitest";
import { futureDateHint } from "./import-hinweis.ts";

describe("Hinweis bei Umsätzen nach heute (#2481)", () => {
  it("nennt die Zahl der vorgemerkten Umsätze mit Datum nach heute", () => {
    expect(futureDateHint([{ bookingDate: "2026-12-09" }, { bookingDate: "2026-12-03" }, { bookingDate: "2026-12-10" }], "2026-12-03")).toBe(
      "2 Umsatz/Umsätze mit einem Datum nach heute (vorgemerkt).",
    );
  });

  it("schweigt, wenn kein Umsatz nach heute datiert ist", () => {
    expect(futureDateHint([{ bookingDate: "2026-12-03" }, { bookingDate: "2026-12-02" }], "2026-12-03")).toBeNull();
  });
});
