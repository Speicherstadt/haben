import { describe, expect, it } from "vitest";
import {
  buchungsregelBedingungTrifft,
  buchungsregelBeschreibung,
  buchungsregelTrifft,
  buchungsregelVorschlag,
  type Buchungsregel,
  type BuchungsregelBedingung,
} from "./buchungsregel.ts";
import type { KategorieAngabe } from "./direkt-kategorie.ts";

const tx = (amount: number, counterpartyName: string, purpose: string) => ({ amount, counterpartyName, purpose, bookingDate: "2026-12-12" });

const text = (feld: "gegenpartei" | "verwendungszweck", operator: BuchungsregelBedingung["operator"], wert: string): BuchungsregelBedingung => ({
  feld,
  operator,
  text: wert,
});

const betrag = (operator: BuchungsregelBedingung["operator"], wert: number): BuchungsregelBedingung => ({ feld: "betrag", operator, betrag: wert });

const ziel: KategorieAngabe = { kategorie: "nichtSteuerbar", steuersatz: 0 };

const regel = (bedingungen: BuchungsregelBedingung[], extra: Partial<Buchungsregel> = {}): Buchungsregel => ({
  id: "r1",
  position: 0,
  aktiv: true,
  alleBedingungen: true,
  alleKonten: true,
  kontoIds: [],
  bedingungen,
  ziel,
  ...extra,
});

describe("Buchungsregeln: Bedingungen", () => {
  it("vergleicht Text ohne Groß-/Kleinschreibung und ohne Leerzeichen am Rand", () => {
    const umsatz = tx(1250, "  Amazon EU  ", "Erstattung · WAREHOUSE_DAMAGE");
    expect(buchungsregelBedingungTrifft(umsatz, text("gegenpartei", "ist", "amazon eu"))).toBe(true);
    expect(buchungsregelBedingungTrifft(umsatz, text("gegenpartei", "istNicht", "Amazon"))).toBe(true);
    expect(buchungsregelBedingungTrifft(umsatz, text("verwendungszweck", "enthaelt", "warehouse_damage"))).toBe(true);
    expect(buchungsregelBedingungTrifft(umsatz, text("verwendungszweck", "enthaeltNicht", "warehouse_damage"))).toBe(false);
  });

  it("„ist“ meint den ganzen Text, „enthält“ einen Teil", () => {
    const umsatz = tx(1250, "Amazon EU", "Erstattung · WAREHOUSE_DAMAGE");
    expect(buchungsregelBedingungTrifft(umsatz, text("verwendungszweck", "ist", "WAREHOUSE_DAMAGE"))).toBe(false);
    expect(buchungsregelBedingungTrifft(umsatz, text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE"))).toBe(true);
  });

  it("vergleicht Beträge vorzeichenbehaftet und strikt", () => {
    const umsatz = tx(1250, "Amazon", "Erstattung");
    expect(buchungsregelBedingungTrifft(umsatz, betrag("ist", 1250))).toBe(true);
    expect(buchungsregelBedingungTrifft(umsatz, betrag("istNicht", 1250))).toBe(false);
    expect(buchungsregelBedingungTrifft(umsatz, betrag("groesser", 1250))).toBe(false);
    expect(buchungsregelBedingungTrifft(umsatz, betrag("groesser", 1249))).toBe(true);
    expect(buchungsregelBedingungTrifft(umsatz, betrag("kleiner", 1250))).toBe(false);
    expect(buchungsregelBedingungTrifft(umsatz, betrag("kleiner", 1251))).toBe(true);
    expect(buchungsregelBedingungTrifft(tx(-1250, "Amazon", "Abbuchung"), betrag("kleiner", 0))).toBe(true);
  });

  it("trifft nicht ohne Wert oder mit einem Operator des anderen Felds", () => {
    expect(buchungsregelBedingungTrifft(tx(0, "", ""), text("gegenpartei", "ist", "   "))).toBe(false);
    expect(buchungsregelBedingungTrifft(tx(0, "", ""), { feld: "betrag", operator: "enthaelt", betrag: 0 })).toBe(false);
    expect(buchungsregelBedingungTrifft(tx(0, "", ""), { feld: "gegenpartei", operator: "groesser", text: "a" })).toBe(false);
  });

  it("verknüpft alle Bedingungen mit UND oder ODER", () => {
    const umsatz = tx(1250, "Amazon EU", "Erstattung · WAREHOUSE_DAMAGE");
    const bedingungen = [text("gegenpartei", "enthaelt", "amazon"), text("verwendungszweck", "enthaelt", "warehouse_damage")];
    expect(buchungsregelTrifft(umsatz, { alleBedingungen: true, bedingungen })).toBe(true);
    expect(buchungsregelTrifft(umsatz, { alleBedingungen: false, bedingungen })).toBe(true);
    expect(buchungsregelTrifft(umsatz, { alleBedingungen: true, bedingungen: [...bedingungen, betrag("groesser", 2000)] })).toBe(false);
    expect(buchungsregelTrifft(umsatz, { alleBedingungen: false, bedingungen: [...bedingungen, betrag("groesser", 2000)] })).toBe(true);
  });

  it("trifft ohne Bedingung nie", () => {
    expect(buchungsregelTrifft(tx(1250, "Amazon", "Erstattung"), { alleBedingungen: true, bedingungen: [] })).toBe(false);
  });
});

describe("Buchungsregeln: Beschreibung und Vorschlag", () => {
  it("beschreibt Bedingungen in einem Satz", () => {
    const beschreibung = buchungsregelBeschreibung({
      alleBedingungen: true,
      bedingungen: [text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE"), betrag("groesser", 0)],
    });
    expect(beschreibung).toBe("Verwendungszweck enthält „WAREHOUSE_DAMAGE“ und Betrag größer als 0,00\u00a0€");
  });

  it("nimmt die erste passende Regel und überspringt deaktivierte, fremde Konten und nicht buchbare Ziele", () => {
    const umsatz = tx(1250, "Amazon EU", "Erstattung · WAREHOUSE_DAMAGE");
    const regeln = [
      regel([text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE")], { id: "aus", aktiv: false }),
      regel([text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE")], { id: "anderes-konto", alleKonten: false, kontoIds: ["k2"] }),
      regel([text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE")], {
        id: "unbrauchbar",
        ziel: { kategorie: "steuerfrei", steuersatz: 0 },
      }),
      regel([text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE")], { id: "passt", position: 3 }),
      regel([text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE")], { id: "danach", position: 4 }),
    ];
    expect(buchungsregelVorschlag(umsatz, "k1", regeln, false, false)).toMatchObject({
      kind: "kategorie",
      kategorie: ziel,
      regel: { id: "passt", beschreibung: "Verwendungszweck enthält „WAREHOUSE_DAMAGE“" },
    });
  });

  it("überspringt Spenden, wenn die Sphären ausgeschaltet sind", () => {
    const umsatz = tx(1000, "Förderverein", "SPENDE");
    const regeln = [regel([text("verwendungszweck", "enthaelt", "SPENDE")], { ziel: { kategorie: "spendeErhalten", steuersatz: 0 } })];
    expect(buchungsregelVorschlag(umsatz, "k1", regeln, false, false)).toBeNull();
    expect(buchungsregelVorschlag(umsatz, "k1", regeln, false, true)).toMatchObject({ kind: "kategorie" });
  });

  it("gibt ohne passende oder buchbare Regel nichts zurück", () => {
    const umsatz = tx(1250, "Amazon EU", "Erstattung");
    expect(buchungsregelVorschlag(umsatz, "k1", [regel([text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE")])], false, false)).toBeNull();
    expect(
      buchungsregelVorschlag(
        tx(1250, "Amazon EU", "Erstattung · WAREHOUSE_DAMAGE"),
        "k1",
        [regel([text("verwendungszweck", "enthaelt", "WAREHOUSE_DAMAGE")], { ziel: { kategorie: "steuerfrei", steuersatz: 0 } })],
        false,
        false,
      ),
    ).toBeNull();
  });
});
