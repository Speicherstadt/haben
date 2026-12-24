import { describe, expect, it } from "vitest";
import type { LiquiditaetsPosten } from "./liquiditaet.ts";
import { ALLE_KUNDEN, szenarioKunden, verschiebePosten } from "./liquiditaet-szenario.ts";

const eingang = (rest: Partial<LiquiditaetsPosten>): LiquiditaetsPosten => ({
  datum: "2026-11-30",
  betrag: 119_000,
  richtung: "ein",
  text: "RE-1 · Nordwerk",
  quelle: { art: "rechnung", id: "r1" },
  sicherheit: "erwartet",
  kunde: { id: "a", name: "Nordwerk" },
  ...rest,
});

describe("Szenario „Kunde zahlt N Tage später“", () => {
  const nordwerk = eingang({});
  const andere = eingang({ kunde: { id: "b", name: "Älter GmbH" }, quelle: { art: "rechnung", id: "r2" } });
  const miete = eingang({ richtung: "aus", kunde: undefined, quelle: { art: "beleg", id: "b1" } });

  it("verschiebt nur die Eingänge des Kunden und macht sie geschätzt", () => {
    expect(verschiebePosten([nordwerk, andere, miete], { kunde: "a", tage: 30 }, "BY")).toEqual([
      { ...nordwerk, datum: "2026-12-30", sicherheit: "geschaetzt" },
      andere,
      miete,
    ]);
  });

  it("alle Kunden: jeder Eingang mit Kunde, sonst nichts", () => {
    expect(verschiebePosten([nordwerk, andere, miete], { kunde: ALLE_KUNDEN, tage: 14 }, "BY").map((p) => p.datum)).toEqual([
      "2026-12-14",
      "2026-12-14",
      "2026-11-30",
    ]);
  });

  it("fällt der neue Termin auf ein Wochenende oder einen Feiertag, zahlt der Kunde am nächsten Werktag", () => {
    // 25 Tage nach dem 30.11. ist der 25.12.2026, ein Freitag; danach Wochenende
    expect(verschiebePosten([nordwerk], { kunde: "a", tage: 25 }, "BY")[0]!.datum).toBe("2026-12-28");
  });

  it.each([
    ["mit der Zahlung (Ist): wandert mit", { betrag: 19_000, datum: "2026-11-30", mitZahlung: true as const }, "2026-12-30"],
    ["ohne Bezug zur Zahlung (Soll): bleibt", { betrag: 19_000, datum: "2026-10-31" }, "2026-10-31"],
    [
      "Anzahlung bei Soll: höchstens bis zum Ende der Leistung",
      { betrag: 19_000, datum: "2026-11-30", mitZahlung: true as const, spaetestens: "2026-12-15" },
      "2026-12-15",
    ],
    ["Ende der Leistung erst nach der Zahlung", { betrag: 19_000, datum: "2026-11-30", mitZahlung: true as const, spaetestens: "2027-03-31" }, "2026-12-30"],
  ])("Umsatzsteuer %s", (_, steuer, erwartet) => {
    expect(verschiebePosten([eingang({ steuer })], { kunde: "a", tage: 30 }, "BY")[0]!.steuer).toEqual({ ...steuer, datum: erwartet });
  });

  it("Auswahl: jeder Kunde einmal, nach Namen", () => {
    expect(szenarioKunden([nordwerk, andere, nordwerk, miete])).toEqual([
      { id: "b", name: "Älter GmbH" },
      { id: "a", name: "Nordwerk" },
    ]);
  });
});
