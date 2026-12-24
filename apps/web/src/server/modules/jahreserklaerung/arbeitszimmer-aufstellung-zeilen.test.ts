import { describe, expect, it } from "vitest";
import type { Journalzeile } from "./arbeitszimmer-aufstellung-abfragen.ts";
import { aufwandszeilen, betraegeDerZeile, wieInDerEuer } from "./arbeitszimmer-aufstellung-zeilen.ts";
import type { Beleg, Gruppe } from "./arbeitszimmer-belege.ts";

describe("Anteile der Arbeitszimmer-Zeilen an einer Zahlung", () => {
  const zeilen = [
    { index: 0, linie: 4_000, anteil: 1_001 },
    { index: 2, linie: 6_000, anteil: 1_501 },
  ];

  it("legt einen Rundungsrest zur Anlage EÜR auf die größte Zeile", () => {
    expect([...wieInDerEuer(zeilen, 2_501, 3)]).toEqual([
      [0, 1_001],
      [2, 1_500],
    ]);
  });

  it("lässt eine größere Abweichung stehen, damit der Abgleich mit der Anlage EÜR sie meldet", () => {
    expect([...wieInDerEuer(zeilen, 7_502, 3)]).toEqual([
      [0, 1_001],
      [2, 1_501],
    ]);
  });
});

describe("Zeilen mit Aufwand für das Arbeitszimmer", () => {
  const zeile = (account: string, soll: number, taxCode: string | null): Journalzeile => ({
    entryId: "b1",
    account,
    debit: Math.max(soll, 0),
    credit: Math.max(-soll, 0),
    taxCode,
    kost1: null,
    kost2: null,
  });
  const linien = (kr: "SKR03" | "SKR04", zeilen: Journalzeile[]) => aufwandszeilen(kr, zeilen, undefined).map((z) => z.linie);

  it("lässt die nicht abziehbare Steuer nach § 13b weg, auch in einer Gutschrift und solange die Steuer geparkt ist", () => {
    expect(linien("SKR03", [zeile("4288", 100_000, "RC13bEU"), zeile("4288", 19_000, "keineVSt"), zeile("1787", -19_000, "RC13bEU")])).toEqual([100_000]);
    expect(linien("SKR04", [zeile("6348", -100_000, "RC13bInland"), zeile("6348", -19_000, "keineVSt"), zeile("3837", 19_000, "RC13bInland")])).toEqual([
      -100_000,
    ]);
    expect(linien("SKR03", [zeile("4288", 100_000, null), zeile("4288", 19_000, "keineVSt"), zeile("1787", -19_000, "RC13bEU")])).toEqual([100_000]);
  });

  it("behält die nicht abziehbare Vorsteuer aus einer Rechnung mit Umsatzsteuer, sie ist an den Lieferanten gezahlt", () => {
    expect(linien("SKR03", [zeile("4288", 100_000, "VSt19"), zeile("4288", 9_500, "keineVSt"), zeile("1576", 9_500, "VSt19")])).toEqual([100_000, 9_500]);
  });

  const gruppe = (satz: number, netto: number, steuer: number): Gruppe => ({
    satz,
    netto,
    steuer,
    privat: 0,
    kost1: null,
    kost2: null,
    beschreibung: `${satz}`,
  });
  const zuordnung = (gruppen: Gruppe[], taxCode: string, betrieblich: number) =>
    betraegeDerZeile({ gruppen } as Beleg, { taxCode, kost1: null, kost2: null, betrieblich, selbstGeschuldet: true }, false);

  it("ordnet bei selbst geschuldeter Steuer nach dem Netto zu, beim Erwerb nach dem Satz im Schlüssel", () => {
    const gruppen = [gruppe(1900, 50_000, 9_500), gruppe(700, 10_000, 700)];
    expect(zuordnung(gruppen, "RC13bEU", 10_000)).toMatchObject({ betraege: { netto: 10_000, steuer: 700 }, offen: false, ohnePosition: false });
    expect(zuordnung(gruppen, "RC13bEU", 60_000)).toMatchObject({ betraege: { netto: 60_000, steuer: 10_200 }, offen: false, ohnePosition: false });
    expect(zuordnung([gruppe(1900, 50_000, 9_500), gruppe(700, 50_000, 3_500)], "IGE7", 50_000)).toMatchObject({ betraege: { netto: 50_000, steuer: 3_500 } });
  });

  it("rät bei zwei Sätzen mit demselben Netto nicht", () => {
    expect(zuordnung([gruppe(1900, 50_000, 9_500), gruppe(700, 50_000, 3_500)], "RC13bEU", 50_000)).toMatchObject({ offen: true, ohnePosition: false });
  });
});
