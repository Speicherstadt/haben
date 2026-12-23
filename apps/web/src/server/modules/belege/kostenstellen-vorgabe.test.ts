import { PRIVATENTNAHME } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { betraegeDerEingabe } from "./beleg-eingabe.ts";
import { gemeinsameKostenstellen, istVorgabePosition } from "./kostenstellen-vorgabe.ts";
import type { PositionInput } from "./splits.ts";

// Gerechnet wird ohne Datenbank, positionen.ts holt aber den Client; ohne DATABASE_URL (Testteil der CI) schlüge der Import fehl
vi.mock("../../db/index.ts", () => ({ db: {}, schema: {} }));

const KFZ = "11111111-1111-4111-8111-111111111111";
const NORD = "22222222-2222-4222-8222-222222222222";
const KONTO = "33333333-3333-4333-8333-333333333333";
const beide = { kost1Id: KFZ, kost2Id: NORD };
const ohne = { kost1Id: null, kost2Id: null };

describe("„Mit KI neu auslesen“: welche Kostenstelle bleibt (#3501)", () => {
  it("ein Privatanteil trägt keine und hebt die der betrieblichen Positionen nicht auf", () => {
    expect(
      gemeinsameKostenstellen([
        { category: "kfzBetrieb", ...beide },
        { category: PRIVATENTNAHME, ...ohne },
        { category: "kfzBetrieb", ...beide },
      ]),
    ).toEqual(beide);
  });

  it("ebenso eine Position Einfuhrumsatzsteuer im Sammelbeleg, auch als erste", () => {
    expect(
      gemeinsameKostenstellen([
        { category: "einfuhrumsatzsteuer", ...ohne },
        { category: "wareneinkauf", ...beide },
      ]),
    ).toEqual(beide);
  });
});

describe("leere Position mit der Kostenstelle vom Hochladen (#3501)", () => {
  const leer: PositionInput = {
    category: null,
    ownAccountId: null,
    ...beide,
    taxRate: 1900,
    net: 0,
    tax: null,
    description: "",
    parentId: null,
    allocation: null,
  };
  const saetze = (position: PositionInput) =>
    betraegeDerEingabe({ currency: "EUR", amounts: [], positions: [position] }).map(({ taxRate, net, tax }) => [taxRate, net, tax]);

  it("ergibt keinen Satz, auch nur mit KOST1 oder nur mit KOST2", () => {
    expect([leer, { ...leer, kost2Id: null }, { ...leer, kost1Id: null }].map(saetze)).toEqual([[], [], []]);
  });

  it.each([
    ["Kategorie", { category: "kfzBetrieb" }],
    ["eigenem Konto", { ownAccountId: KONTO }],
    ["Beschreibung", { description: "Kulanz" }],
  ] satisfies [string, Partial<PositionInput>][])("mit %s ist es eine Position zu 0,00 € wie ohne Kostenstelle", (_, angabe) => {
    expect(saetze({ ...leer, ...angabe })).toEqual([[1900, 0, 0]]);
    expect(saetze({ ...leer, ...ohne, ...angabe })).toEqual([[1900, 0, 0]]);
  });

  it("mit Betrag, aber noch ohne Kategorie, etwa aus einer E-Rechnung, zählt ihr Satz", () => {
    expect(saetze({ ...leer, net: 10_000 })).toEqual([[1900, 10_000, 1_900]]);
  });

  it("eine Steuer laut Beleg zu ihrem Satz geht nicht verloren, auch wenn der Betrag noch fehlt", () => {
    const steuer = { taxRate: 1900, net: 0, tax: 1_900, vorsteuerAnteil: null, originalNet: null, originalTax: null };
    const betraege = (position: PositionInput) => betraegeDerEingabe({ currency: "EUR", amounts: [steuer], positions: [position] });
    expect(betraege({ ...leer, ...ohne })).toEqual([steuer]);
    expect(betraege(leer)).toEqual([steuer]);
  });

  it("eine Steuer von 0,00 € oder zu einem anderen Satz macht aus ihr keinen Satz", () => {
    const satz = { taxRate: 700, net: 10_000, tax: 700, vorsteuerAnteil: null, originalNet: null, originalTax: null };
    const ware: PositionInput = { ...leer, category: "wareneinkauf", taxRate: 700, net: 10_000 };
    expect(betraegeDerEingabe({ currency: "EUR", amounts: [satz], positions: [leer, ware] })).toEqual([satz]);
    expect(betraegeDerEingabe({ currency: "EUR", amounts: [{ ...satz, taxRate: 1900, net: 0, tax: 0 }], positions: [leer] })).toEqual([]);
  });

  it("in Fremdwährung ohne Kurs zählt das Netto laut Beleg: 100,00 USD sind keine leere Position", () => {
    expect(istVorgabePosition({ ...leer, originalNet: 10_000 })).toBe(false);
    expect(istVorgabePosition({ ...leer, originalNet: 0 })).toBe(true);
  });
});
