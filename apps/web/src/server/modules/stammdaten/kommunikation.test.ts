import { describe, expect, it } from "vitest";
import { kommunikationSchema } from "./kommunikation.ts";

const eintrag = (art: "email" | "telefon" | "webseite", zweck: string, wert: string) => ({ art, zweck, wert });

describe("Kontaktwege (Eingabe)", () => {
  it("lässt leere Zeilen weg, zieht Telefonnummern zusammen und setzt Webseiten auf Allgemein", () => {
    const result = kommunikationSchema.safeParse([
      eintrag("email", "buchhaltung", " bu@kunde.de "),
      eintrag("email", "allgemein", "   "),
      eintrag("telefon", "mobil", " 0170  123 "),
      eintrag("webseite", "fax", "www.kunde.de"),
    ]);
    expect(result.success).toBe(true);
    expect(result.success && result.data).toEqual([
      { art: "email", zweck: "buchhaltung", wert: "bu@kunde.de" },
      { art: "telefon", zweck: "mobil", wert: "0170 123" },
      { art: "webseite", zweck: "allgemein", wert: "www.kunde.de" },
    ]);
  });

  it("lehnt eine ungültige Adresse, eine Webseite mit Leerzeichen und eine falsche Nummer ab", () => {
    const adresse = kommunikationSchema.safeParse([eintrag("email", "allgemein", "keine-adresse")]);
    expect(adresse.success).toBe(false);
    expect(adresse.error?.issues[0]?.message).toBe("Keine gültige E-Mail-Adresse");
    expect(kommunikationSchema.safeParse([eintrag("webseite", "allgemein", "www.kunde de")]).success).toBe(false);
    expect(kommunikationSchema.safeParse([eintrag("telefon", "arbeit", "keine Nummer")]).success).toBe(false);
  });

  it("lehnt einen Zweck ab, der nicht zur Art gehört, auch eine geerbte Eigenschaft wie toString", () => {
    expect(kommunikationSchema.safeParse([eintrag("email", "mobil", "a@kunde.de")]).success).toBe(false);
    expect(kommunikationSchema.safeParse([eintrag("telefon", "toString", "0170 1")]).success).toBe(false);
  });

  it("erlaubt höchstens fünf Einträge je Art", () => {
    const fuenf = Array.from({ length: 5 }, (_, i) => eintrag("email", "allgemein", `a${i}@kunde.de`));
    expect(kommunikationSchema.safeParse(fuenf).success).toBe(true);
    expect(kommunikationSchema.safeParse([...fuenf, eintrag("email", "allgemein", "a5@kunde.de")]).success).toBe(false);
  });
});
