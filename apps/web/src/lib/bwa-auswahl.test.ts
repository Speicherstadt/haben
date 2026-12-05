import { describe, expect, it } from "vitest";
import { auswahl, bwaExportAdresse, bwaSucheAusAbfrage } from "./bwa-auswahl.ts";

/* Auswahl der BWA für Seite und Export (#1635): dieselbe Adresse ergibt denselben Zeitraum */

describe("Adresse des Exports", () => {
  const maerz = auswahl({ jahr: 2026, zeitraum: "m3", vergleich: "keiner" });

  it("Jahr, Zeitraum und Vergleich immer, von–bis nur beim freien Zeitraum, leere Zeilen und A3 nur gewählt", () => {
    expect(bwaExportAdresse("csv", maerz, false)).toBe("/api/auswertungen/bwa/csv?jahr=2026&zeitraum=m3&vergleich=keiner");
    expect(bwaExportAdresse("pdf", maerz, true, "a3")).toBe("/api/auswertungen/bwa/pdf?jahr=2026&zeitraum=m3&vergleich=keiner&leer=1&papier=a3");
    const frei = auswahl({ jahr: 2026, zeitraum: "frei", von: "2026-01-15", bis: "2026-02-10" });
    expect(bwaExportAdresse("csv", frei, false)).toBe("/api/auswertungen/bwa/csv?jahr=2026&zeitraum=frei&vergleich=vorjahr&von=2026-01-15&bis=2026-02-10");
  });

  it("die Abfrage ergibt dieselbe Auswahl wie die Seite; die aufgeklappte Zeile und das Papier zählen nicht", () => {
    for (const [wahl, leer] of [
      [maerz, false],
      [auswahl({ jahr: 2025, zeitraum: "q4", vergleich: "vorperiode" }), true],
      [auswahl({ jahr: 2026, zeitraum: "frei", von: "2026-01-15", bis: "2026-02-10", vergleich: "vorjahr" }), false],
      [auswahl({ jahr: 2024, zeitraum: "jahr" }), true],
    ] as const) {
      const abfrage = new URL(bwaExportAdresse("pdf", wahl, leer, "a3"), "http://localhost").searchParams;
      abfrage.set("zeile", "erloese");
      const suche = bwaSucheAusAbfrage(abfrage);
      expect(suche && auswahl(suche)).toEqual(wahl);
      expect(suche?.leer === 1).toBe(leer);
      expect(suche).not.toHaveProperty("zeile");
    }
  });

  it("eine Abfrage, die nicht passt, ergibt null", () => {
    expect(bwaSucheAusAbfrage(new URLSearchParams("jahr=zweitausend"))).toBeNull();
    expect(bwaSucheAusAbfrage(new URLSearchParams("zeitraum=woche"))).toBeNull();
    expect(bwaSucheAusAbfrage(new URLSearchParams("leer=2"))).toBeNull();
    expect(bwaSucheAusAbfrage(new URLSearchParams("jahr=1990"))).toBeNull();
  });
});
