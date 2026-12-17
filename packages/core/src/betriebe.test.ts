import { describe, expect, it } from "vitest";
import { betriebeAktiv, betriebeGruppe, ersterBetriebName, GRUPPE_OHNE_BETRIEB, GRUPPE_OHNE_KOST1, HAUPTBETRIEB_NAME, vorsteuerVorgabe } from "./betriebe.ts";
import { RECHTSFORM_KEYS } from "./rechtsform.ts";

describe("betriebeAktiv", () => {
  it("gilt nur im Einzelunternehmen und e.K. mit eingeschaltetem Schalter", () => {
    expect(betriebeAktiv({ rechtsform: "einzelunternehmen", mehrereBetriebe: true })).toBe(true);
    expect(betriebeAktiv({ rechtsform: "ek", mehrereBetriebe: true })).toBe(true);
    expect(betriebeAktiv({ rechtsform: "einzelunternehmen", mehrereBetriebe: false })).toBe(false);
  });

  it("gilt in keiner anderen Rechtsform, auch nicht bei gespeichertem Schalter", () => {
    for (const rechtsform of RECHTSFORM_KEYS.filter((r) => r !== "einzelunternehmen" && r !== "ek")) {
      expect(betriebeAktiv({ rechtsform, mehrereBetriebe: true })).toBe(false);
    }
  });
});

describe("betriebeGruppe", () => {
  const betriebe = new Map([["PV1", "b-pv"]]);
  it("ordnet nach dem Betrieb der Kostenstelle, getrennt davon KOST1 ohne Betrieb und ohne KOST1", () => {
    expect(betriebeGruppe("PV1", betriebe)).toBe("b-pv");
    expect(betriebeGruppe("ALT", betriebe)).toBe(GRUPPE_OHNE_BETRIEB);
    expect(betriebeGruppe(null, betriebe)).toBe(GRUPPE_OHNE_KOST1);
  });
});

describe("ersterBetriebName", () => {
  it("nimmt die Tätigkeit der Firmendaten, ohne sie den Hauptbetrieb", () => {
    expect(ersterBetriebName("  IT-Beratung ")).toBe("IT-Beratung");
    expect(ersterBetriebName("")).toBe(HAUPTBETRIEB_NAME);
    expect(ersterBetriebName("x".repeat(100))).toHaveLength(80);
    // 80 Zeichen wie die Prüfung in der Datenbank, ohne ein Emoji zu zerschneiden oder Leerraum am Ende zu lassen
    expect(ersterBetriebName("🌞".repeat(100))).toBe("🌞".repeat(80));
    expect(ersterBetriebName(`${"x".repeat(79)} Ende`)).toBe("x".repeat(79));
  });
});

describe("vorsteuerVorgabe", () => {
  const firma = { kleinunternehmer: false, ohneVorsteuerabzug: false };
  const arzt = { kleinunternehmer: false, ohneVorsteuerabzug: true };
  it("nimmt die Angabe des Betriebs, ohne sie (null) die der Firmendaten", () => {
    expect(vorsteuerVorgabe(firma, null)).toBe(10_000);
    expect(vorsteuerVorgabe(firma, { ohneVorsteuerabzug: null })).toBe(10_000);
    expect(vorsteuerVorgabe(firma, { ohneVorsteuerabzug: true })).toBe(0);
    expect(vorsteuerVorgabe(arzt, { ohneVorsteuerabzug: null })).toBe(0);
    expect(vorsteuerVorgabe(arzt, { ohneVorsteuerabzug: false })).toBe(10_000);
  });
  it("lässt einen Kleinunternehmer nie abziehen, auch nicht mit der Angabe „mit“ am Betrieb", () => {
    expect(vorsteuerVorgabe({ kleinunternehmer: true, ohneVorsteuerabzug: false }, { ohneVorsteuerabzug: false })).toBe(0);
  });
});
