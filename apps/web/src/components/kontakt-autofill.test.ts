import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Das Kontaktformular gehört einem Dritten: kein Token, mit dem der Browser die eigenen Daten einfüllt (#2108) */

const quellen = ["./ContactFormTeile.tsx", "./ContactAddressFields.tsx", "./ContactKommunikation.tsx"].map((datei) =>
  readFileSync(new URL(datei, import.meta.url), "utf8"),
);

describe("Kontaktformular", () => {
  it("füllt Name, E-Mail, Telefon und Anschrift nicht aus den Daten des Browsers", () => {
    const werte = quellen.flatMap((text) => [...text.matchAll(/autoComplete="([^"]+)"/g)].map((t) => t[1]));
    expect(werte.length).toBeGreaterThanOrEqual(7);
    expect(werte.filter((wert) => wert !== "off")).toEqual([]);
  });
});
