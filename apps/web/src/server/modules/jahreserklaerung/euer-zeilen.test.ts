import { describe, expect, it } from "vitest";
import { euerZeilen, euerZeilenFuerListe } from "./euer-zeilen.ts";

const kz = (zeilen: { kz: string }[]) => zeilen.map((z) => z.kz);

/**
 * Der Befund aus dem Abnahmelauf (#3151): Arbeitszimmer über zwölf Monate (1.260,00 €) und drei Homeoffice-Tage im
 * Dezember (18,00 €). Die Tagespauschale des Dezembers fällt mit dem Arbeitszimmer zusammen (§ 4 Abs. 5 Satz 1 Nr. 6c
 * Satz 3 EStG) und geht deshalb nicht in die Anlage EÜR; `buildEuerXml` lässt das Element dann weg
 * (euer-erklaerung.test.ts, „lässt die Tagespauschale ganz weg“).
 */
const tf9 = { figures: { arbeitszimmer: 126_000, tagespauschale: 1_800 }, tagespauschaleAusschluss: { betrag: 1_800 } };

describe("Zeilen der Anlage EÜR für die Anzeige", () => {
  it("führt die Feldkennung der Tagespauschale nicht, wenn sie ganz ausgeschlossen ist (#3151)", () => {
    const zeilen = euerZeilenFuerListe(tf9);
    expect(kz(zeilen.ausgaben)).toContain("E6003101");
    expect(kz(zeilen.ausgaben)).not.toContain("E6006405");
    // Der Betrag steht vollständig beim Arbeitszimmer; der Ausschluss kürzt nur die Tagespauschale
    expect(zeilen.ausgaben.find((z) => z.kz === "E6003101")?.amount).toBe(126_000);
  });

  it("zeigt bei teilweisem Ausschluss den gekürzten Betrag (#3151)", () => {
    const zeilen = euerZeilen({ figures: { arbeitszimmer: 63_000, tagespauschale: 14_400 }, tagespauschaleAusschluss: { betrag: 7_200 } }, [
      "arbeitszimmer",
      "tagespauschale",
    ]);
    expect(zeilen.map((z) => [z.kz, z.amount])).toEqual([
      ["E6003101", 63_000],
      ["E6006405", 7_200],
    ]);
  });

  it("lässt die Figuren roh, damit der Hinweis beide Beträge nennen kann (#2391)", () => {
    const figuren = { arbeitszimmer: 63_000, tagespauschale: 14_400 };
    euerZeilenFuerListe({ figures: figuren, tagespauschaleAusschluss: { betrag: 7_200 } });
    expect(figuren).toEqual({ arbeitszimmer: 63_000, tagespauschale: 14_400 });
  });

  it("nimmt Entnahmen und Einlagen auch mit 0,00 € in die nachrichtlichen Zeilen", () => {
    const zeilen = euerZeilenFuerListe({ figures: {}, tagespauschaleAusschluss: { betrag: 0 } });
    expect(zeilen.privat.map((z) => [z.kz, z.amount])).toEqual([
      ["E6006601", 0],
      ["E6006701", 0],
    ]);
    expect(zeilen.ausgaben).toEqual([]);
    expect(zeilen.einnahmen).toEqual([]);
  });
});
