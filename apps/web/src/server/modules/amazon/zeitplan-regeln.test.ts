import { describe, expect, it } from "vitest";
import { addTage, type LetztePruefung, istFaellig, naechstePruefung } from "./zeitplan-regeln.ts";

/*
 * Regeln des automatischen Abrufs (#2562) ohne Datenbank: `heute` und `jetztStunde` sind deutsche Zeit und kommen im
 * Test von Hand, damit die Zeitzone des Rechners keine Rolle spielt.
 */

const letzte = (zeit: string | null, mehr: Partial<LetztePruefung> = {}): LetztePruefung => ({
  zeit: zeit ? new Date(zeit) : null,
  fehlgeschlagen: false,
  unvollstaendig: false,
  ...mehr,
});

const jetzt = (iso: string) => new Date(iso);

describe("Amazon-Zeitplan: fällig?", () => {
  it("prüft ohne letzte Prüfung erst ab der gewählten Stunde", () => {
    expect(istFaellig("taeglich", letzte(null), jetzt("2026-12-05T04:59:00Z"), "2026-12-05", 5, 6)).toBe(false);
    expect(istFaellig("taeglich", letzte(null), jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 6, 6)).toBe(true);
  });

  it("täglich: einmal je Kalendertag ab der Stunde", () => {
    expect(istFaellig("taeglich", letzte("2026-12-04T10:00:00Z"), jetzt("2026-12-05T04:59:00Z"), "2026-12-05", 5, 6)).toBe(false);
    expect(istFaellig("taeglich", letzte("2026-12-04T10:00:00Z"), jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 6, 6)).toBe(true);
    // Schon heute geprüft: erst morgen wieder, auch wenn die Stunde noch nicht vorbei ist
    expect(istFaellig("taeglich", letzte("2026-12-05T05:10:00Z"), jetzt("2026-12-05T23:00:00Z"), "2026-12-05", 23, 6)).toBe(false);
  });

  it("wöchentlich und alle 14 Tage: erst nach Ablauf des Abstands", () => {
    const sechs = letzte("2026-11-29T10:00:00Z");
    const sieben = letzte("2026-11-28T10:00:00Z");
    expect(istFaellig("woechentlich", sechs, jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 6, 6)).toBe(false);
    expect(istFaellig("woechentlich", sieben, jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 6, 6)).toBe(true);

    const dreizehn = letzte("2026-11-22T10:00:00Z");
    const vierzehn = letzte("2026-11-21T10:00:00Z");
    expect(istFaellig("vierzehntaegig", dreizehn, jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 6, 6)).toBe(false);
    expect(istFaellig("vierzehntaegig", vierzehn, jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 6, 6)).toBe(true);
  });

  it("nach einem Fehler nach etwa einem Tag erneut, auch beim langen Intervall", () => {
    const vorEinerStunde = letzte("2026-12-05T04:00:00Z", { fehlgeschlagen: true });
    const vorEinemTag = letzte("2026-12-04T04:00:00Z", { fehlgeschlagen: true });
    expect(istFaellig("vierzehntaegig", vorEinerStunde, jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 5, 6)).toBe(false);
    expect(istFaellig("vierzehntaegig", vorEinemTag, jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 5, 6)).toBe(true);
  });

  it("ein vorzeitig beendeter Lauf macht beim nächsten Lauf weiter, auch vor der Stunde", () => {
    const vorEinerMinute = letzte("2026-12-05T04:59:00Z", { unvollstaendig: true });
    expect(istFaellig("woechentlich", vorEinerMinute, jetzt("2026-12-05T05:00:00Z"), "2026-12-05", 5, 6)).toBe(true);
  });
});

describe("Amazon-Zeitplan: nächste Prüfung", () => {
  it("zeigt den nächsten regulären Termin, null wenn jetzt fällig ist", () => {
    expect(naechstePruefung("taeglich", letzte(null), "2026-12-05", 5, 6, true)).toEqual({ tag: "2026-12-05", stunde: 6 });
    expect(naechstePruefung("taeglich", letzte(null), "2026-12-05", 6, 6, true)).toBeNull();
    expect(naechstePruefung("taeglich", letzte("2026-12-04T10:00:00Z"), "2026-12-05", 5, 6, true)).toEqual({ tag: "2026-12-05", stunde: 6 });
    expect(naechstePruefung("taeglich", letzte("2026-12-04T10:00:00Z"), "2026-12-05", 6, 6, true)).toBeNull();
  });

  it("rechnet den Abstand ab dem Tag der letzten Prüfung", () => {
    expect(naechstePruefung("woechentlich", letzte("2026-12-01T10:00:00Z"), "2026-12-05", 6, 6, true)).toEqual({
      tag: "2026-12-08",
      stunde: 6,
    });
    expect(naechstePruefung("vierzehntaegig", letzte("2026-11-28T10:00:00Z"), "2026-12-05", 6, 6, true)).toEqual({
      tag: "2026-12-12",
      stunde: 6,
    });
  });

  it("aus, Fehler und vorzeitiges Ende zeigen keinen regulären Termin", () => {
    expect(naechstePruefung("taeglich", letzte(null), "2026-12-05", 5, 6, false)).toBeNull();
    expect(naechstePruefung("taeglich", letzte("2026-12-04T10:00:00Z", { fehlgeschlagen: true }), "2026-12-05", 5, 6, true)).toBeNull();
    expect(naechstePruefung("taeglich", letzte("2026-12-04T10:00:00Z", { unvollstaendig: true }), "2026-12-05", 5, 6, true)).toBeNull();
  });
});

describe("Amazon-Zeitplan: addTage", () => {
  it("rechnet über Monats- und Jahresgrenzen und im Schaltjahr", () => {
    expect(addTage("2026-12-30", 7)).toBe("2027-01-06");
    expect(addTage("2024-02-28", 2)).toBe("2024-03-01");
    expect(addTage("2026-03-01", -1)).toBe("2026-02-28");
  });
});
