import { describe, expect, it } from "vitest";
import { form43Anteile, type BwaEuerPosten } from "./bwa.ts";
import { ebilanzPosition } from "./ebilanz.ts";
import { outgoingTaxDetailConflict, type OutgoingTaxDetails } from "./outgoing-tax.ts";

describe("One-Stop-Shop in BWA, E-Bilanz und Leistungsort", () => {
  it("trennt in der BWA die Steuer einer eigenen Rechnung vom Nettoerlös", () => {
    const quelle = { buchungId: "b", sourceType: "allocation", sourceId: "s", rechnungId: "r", belegId: null, konto: null, buchungsdatum: "2026-10-01" };
    const konto = (nummer: string, betrag: number) => ({ zeile: "einnahmenSteuerfrei" as const, kontenrahmen: "SKR03" as const, konto: nummer, betrag });
    const posten = {
      datum: "2026-10-01",
      kontenrahmen: "SKR03",
      zeilen: { einnahmenSteuerfrei: 12_000 },
      bewirtungNichtAbziehbar: 0,
      geschenkeNichtAbziehbar: 0,
      gewerbesteuerNichtAbziehbar: 0,
      quelle,
      konten: [konto("8320", 10_000), konto("1767", 2_000)],
    } as BwaEuerPosten;
    expect(form43Anteile(posten).map((a) => [a.zeile, a.betrag])).toEqual([
      ["umsatzsteuer", 2_000],
      ["erloese", 10_000],
    ]);
  });

  it.each([
    ["SKR03", "8320", "1767"],
    ["SKR03", "8331", "1728"],
    ["SKR04", "4320", "3817"],
    ["SKR04", "4331", "3798"],
  ] as const)("stellt in der E-Bilanz %s %s zu den nicht steuerbaren Erlösen und %s zu den Steuerverbindlichkeiten", (kr, erloes, steuer) => {
    expect(ebilanzPosition(kr, erloes, -10_000)).toMatch(/\.untaxable$/);
    expect(ebilanzPosition(kr, steuer, -2_000)).toBe("bs.eqLiab.liab.other.theroffTax.vat");
  });

  it("erkennt verschiedene Verbrauchsländer als Widerspruch", () => {
    const ort = (country: string): OutgoingTaxDetails => ({
      exemption: null,
      ancillary: null,
      foreignPlace: { country, noForeignVat: false },
      assetDisposal: false,
    });
    expect(outgoingTaxDetailConflict("oss_lieferung", ort("AT"), ort("FR"))).toBe("foreignPlace");
    expect(outgoingTaxDetailConflict("oss_leistung", ort("AT"), ort("AT"))).toBeNull();
  });
});
