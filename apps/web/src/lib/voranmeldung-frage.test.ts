import { describe, expect, it } from "vitest";
import { type BetroffeneVoranmeldung, folgen, wirkungText, zusammenfassen } from "./voranmeldung-frage.ts";

const am = (month: number, umsatzsteuer: number, vorsteuer = 0): BetroffeneVoranmeldung => ({ year: 2026, month, umsatzsteuer, vorsteuer });
const glatt = (text: string) => text.replaceAll("\u00a0", " ");

describe("Rückfrage zur abgegebenen Voranmeldung (#4413)", () => {
  it("nennt, was dazukommt", () => {
    expect(glatt(wirkungText(am(10, 1_900)))).toBe("+19,00 € Umsatzsteuer");
    expect(glatt(wirkungText(am(10, -1_900, 380)))).toMatch(/^[-−]19,00 € Umsatzsteuer, \+3,80 € Vorsteuer$/);
    expect(wirkungText(am(10, 0))).toBe("Steuer unverändert");
  });

  it("mehr Steuer: berichtigen nur, wenn es in der Voranmeldung fehlte (§ 153 AO); Haben kennt nur die eigenen Buchungen", () => {
    for (const fall of [am(10, 1_900), am(10, 0, -1_900)]) {
      expect(folgen([fall])).toEqual([
        "Fehlte das in der Voranmeldung, war zu wenig Steuer gemeldet. Berichtige sie dann nach dem Buchen unverzüglich (§ 153 Abs. 1 AO).",
      ]);
    }
  });

  it("späte Eingangsrechnung: keine Pflicht zur Berichtigung, sondern die Frage nach dem Eingang (§ 15 Abs. 1 UStG)", () => {
    const [danach, davor, ...weitere] = folgen([am(10, 0, 1_900)]);
    expect(weitere).toEqual([]);
    expect(danach).toContain("du musst sie nicht berichtigen");
    expect(danach).toContain("in den Zeitraum, in dem du die Rechnung bekommen hast");
    expect(davor).toContain("Jahreserklärung");
    expect(`${danach} ${davor}`).not.toContain("§ 153");
  });

  it("weniger Steuer und gleiche Steuer verlangen nichts sofort", () => {
    expect(folgen([am(10, -1_900)])).toEqual([expect.stringMatching(/^Fehlte das in der Voranmeldung, war zu viel Steuer gemeldet.*Jahreserklärung/)]);
    expect(folgen([am(10, 0)])).toEqual([expect.stringContaining("andere Kennzahlen")]);
  });

  it("nennt je Folge die Zeiträume, sobald sie verschieden sind", () => {
    const texte = folgen([am(9, 1_900), am(10, 1_900), am(11, 0, 1_900)]);
    expect(texte).toHaveLength(3);
    expect(texte[0]).toMatch(/^September und Oktober 2026: Fehlte das in der Voranmeldung, war zu wenig Steuer gemeldet/);
    expect(texte[1]).toMatch(/^November 2026: Kam die Rechnung erst nach dem Zeitraum an/);
    expect(texte[2]).toMatch(/^November 2026: Lag die Rechnung schon vor/);
  });

  it("fasst mehrere Buchungen je Zeitraum zusammen, der älteste zuerst", () => {
    expect(zusammenfassen([am(11, 100), am(10, 1_900), am(11, 200, 50)])).toEqual([am(10, 1_900), am(11, 300, 50)]);
  });
});
