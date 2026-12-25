import { describe, expect, it } from "vitest";
import { aufteilen, ergebnisText, laufName, zusammen } from "./freigabe.ts";

const entwurf = (id: string, weitere: object = {}) => ({
  id,
  kunde: `Kunde ${id}`,
  kennung: id,
  net: 10_000,
  tax: 1_900,
  gross: 11_900,
  zahlungsart: "ueberweisung" as const,
  ...weitere,
});
const geprueft = (id: string, weitere: object = {}) => ({ id, version: "v", grund: null, mailGrund: null, ...weitere });

describe("Freigabe eines Laufs (#2638)", () => {
  const entwuerfe = [entwurf("1"), entwurf("2"), entwurf("3")];
  const pruefung = [geprueft("1"), geprueft("2", { grund: "Keine Positionen" }), geprueft("3", { mailGrund: "Der Kunde hat keine E-Mail-Adresse." })];

  it("ein Entwurf ohne E-Mail-Adresse ist nur ohne Versand wählbar", () => {
    const ohne = aufteilen(entwuerfe, pruefung, false);
    expect(ohne.waehlbar.map((e) => e.id)).toEqual(["1", "3"]);
    expect(ohne.ausgeschlossen.map((e) => [e.id, e.grund])).toEqual([["2", "Keine Positionen"]]);
    const mit = aufteilen(entwuerfe, pruefung, true);
    expect(mit.waehlbar.map((e) => e.id)).toEqual(["1"]);
    expect(mit.ausgeschlossen.map((e) => [e.id, e.grund])).toEqual([
      ["2", "Keine Positionen"],
      ["3", "Der Kunde hat keine E-Mail-Adresse."],
    ]);
  });

  it("was nicht geprüft ist, etwa nach dem Anhalten, ist nicht wählbar", () => {
    const { waehlbar, ausgeschlossen } = aufteilen(entwuerfe, pruefung.slice(0, 1), false);
    expect(waehlbar.map((e) => e.id)).toEqual(["1"]);
    expect(ausgeschlossen.map((e) => e.grund)).toEqual(["Noch nicht geprüft.", "Noch nicht geprüft."]);
  });

  it("zählt Beträge und Zahlungsarten zusammen", () => {
    expect(zusammen([entwurf("1"), entwurf("2"), entwurf("3", { zahlungsart: "lastschrift", net: 100, tax: 19, gross: 119 })])).toEqual({
      anzahl: 3,
      net: 20_100,
      tax: 3_819,
      gross: 23_919,
      zahlungsarten: "2\u00a0×\u00a0Überweisung, 1\u00a0×\u00a0SEPA-Lastschrift",
    });
  });

  it("nennt, was festgeschrieben, gesendet und gescheitert ist", () => {
    const fertig = (versand: object | null) => ({ id: "x", nummer: "2026-1", fehler: null, versand }) as never;
    const offen = { id: "y", nummer: null, fehler: "Grund", versand: null };
    expect(ergebnisText([fertig(null)])).toBe("Eine Rechnung festgeschrieben.");
    expect(
      ergebnisText([fertig({ status: "gesendet" }), fertig({ status: "schon_gesendet" }), fertig({ status: "fehlgeschlagen", fehler: "voll" }), offen]),
    ).toBe("3 Rechnungen festgeschrieben. 2 per E-Mail gesendet, 1 E-Mail gescheitert. 1 Entwurf bleibt offen.");
    expect(ergebnisText([offen, offen])).toBe("Keine Rechnung festgeschrieben. 2 Entwürfe bleiben offen.");
  });

  it("benennt den Lauf mit Quelle, Datum und offenen Entwürfen", () => {
    expect(laufName({ quelle: "abo", datum: "2026-09-01", entwuerfe: 312, fehlgeschlagen: 0 })).toBe("abo · 01.09.2026 · 312 Entwürfe");
    expect(laufName({ quelle: "abo", datum: "2026-09-01", entwuerfe: 0, fehlgeschlagen: 1 })).toBe("abo · 01.09.2026 · 1 E-Mail gescheitert");
  });
});
