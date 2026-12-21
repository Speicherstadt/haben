import { formatDecimal, gemischteVorzeichen } from "@haben/core";
import { describe, expect, it, vi } from "vitest";
import { betraegeDerEingabe, positionenDerEingabe } from "../../../server/modules/belege/beleg-eingabe.ts";
import { positionInputSchema } from "../../../server/modules/belege/splits.ts";
import { abweichendeSteuer, positionenAusDetail, type GespeichertePosition, type GespeicherterSatz } from "./-beleg-laden.ts";
import { anteilVon, neuerAnteil, prozentAnzeige } from "./-beleg-privatanteil.ts";
import {
  aenderePosition,
  neuePosition,
  nextPositionKey,
  positionenFuerSpeichern,
  saetzeDerPositionen,
  wechsleBasis,
  type Basis,
  type PositionState,
} from "./-beleg-positionen.ts";

// beleg-eingabe.ts rechnet ohne Datenbank, holt aber über positionen.ts den Client
vi.mock("../../../server/db/index.ts", () => ({ db: {}, schema: {} }));

// Plus- und Minus-Positionen im selben Steuersatz über Speichern, Neuöffnen und Umschalten (#3608)

type Zeile = { betrag: string; prozent?: string; category?: string; satz?: number };

const eingeben = (zeilen: readonly Zeile[], basis: Basis = "brutto"): PositionState[] =>
  zeilen.flatMap(({ betrag, prozent, category = "telefon", satz = 1900 }) => {
    const position = aenderePosition(neuePosition([], satz), { category: category as PositionState["category"], betrag }, basis);
    return prozent === undefined ? [position] : [position, neuerAnteil(position.key, nextPositionKey(), prozent, satz)];
  });

function speichern(positionen: PositionState[], basis: Basis, steuer: Record<number, string> = {}) {
  const eingabe = {
    currency: "EUR",
    amounts: saetzeDerPositionen(positionen, steuer, basis)!.map((s) => ({ ...s, originalNet: null, originalTax: null, vorsteuerAnteil: null })),
    positions: positionInputSchema.array().parse(positionenFuerSpeichern(positionen, basis)),
  };
  const saetze = betraegeDerEingabe(eingabe);
  return { positionen: positionenDerEingabe(eingabe, saetze), saetze };
}

const oeffnen = (beleg: { positionen: readonly GespeichertePosition[]; saetze: readonly GespeicherterSatz[] }, basis: Basis = "brutto") =>
  positionenAusDetail(beleg.positionen, beleg.saetze, false, basis);

/** Betrag je Position und der Prozentsatz im Feld „davon privat“ */
const sichtbar = (positionen: PositionState[], basis: Basis = "brutto") =>
  positionen
    .filter((p) => p.parentKey === null)
    .map((p) => {
      const anteil = anteilVon(positionen, p.key);
      return anteil ? [p.betrag, prozentAnzeige(p, anteil, basis).text] : [p.betrag];
    });

const beispiel: Zeile[] = [{ betrag: "59,99", prozent: "70" }, { betrag: "-30,00" }];

describe("Plus und Minus im selben Steuersatz (#3608)", () => {
  it("59,99 € mit 70 % privat neben −30,00 € stehen nach dem Speichern wie eingegeben da", () => {
    const beleg = speichern(eingeben(beispiel), "brutto");
    expect(beleg.positionen.map((p) => [p.net, p.tax])).toEqual([
      [1_513, 287],
      [3_528, 671],
      [-2_521, -479],
    ]);
    expect(sichtbar(oeffnen(beleg))).toEqual([["59,99", "70"], ["-30,00"]]);
    expect(abweichendeSteuer(beleg.positionen, beleg.saetze, false, false)).toEqual([]);
  });

  it("Umschalten auf Netto und zurück ändert nach dem Speichern weder Betrag noch Privatanteil", () => {
    const geoeffnet = oeffnen(speichern(eingeben(beispiel), "brutto"));
    const netto = wechsleBasis(geoeffnet, "netto");
    expect(sichtbar(netto, "netto")).toEqual([["50,41", "70"], ["-25,21"]]);
    expect(sichtbar(wechsleBasis(netto, "brutto"))).toEqual([["59,99", "70"], ["-30,00"]]);
  });

  it("ohne die Minus-Position gespeichert bleiben die übrigen Beträge", () => {
    const geoeffnet = oeffnen(speichern(eingeben(beispiel), "brutto"));
    const beleg = speichern(
      geoeffnet.filter((p) => p.betrag !== "-30,00"),
      "brutto",
    );
    expect(beleg.saetze.map((s) => [s.net, s.tax])).toEqual([[5_041, 958]]);
    expect(sichtbar(oeffnen(beleg))).toEqual([["59,99", "70"]]);
  });

  it.each<[string, Zeile[]]>([
    ["hebt sich ohne Privatanteil auf", [{ betrag: "119,00" }, { betrag: "-119,00" }]],
    ["hebt sich mit Privatanteil auf", [{ betrag: "119,00", prozent: "40" }, { betrag: "-119,00" }]],
    ["fast aufgehoben", [{ betrag: "119,00" }, { betrag: "-118,99" }]],
    ["Minus überwiegt", [{ betrag: "9,99", prozent: "25" }, { betrag: "-119,00" }]],
    [
      "Privatanteil auch am Abzug",
      [
        { betrag: "59,99", prozent: "70" },
        { betrag: "-30,00", prozent: "70" },
      ],
    ],
    ["ganz private Position", [{ betrag: "9,99", category: "privatentnahme" }, { betrag: "42,25" }, { betrag: "-9,98" }]],
    ["andere Sätze daneben", [{ betrag: "59,99", prozent: "70" }, { betrag: "-30,00" }, { betrag: "10,70", satz: 700 }, { betrag: "-5,00", satz: 0 }]],
  ])("%s: dieselben Beträge nach zweimal Speichern", (_fall, zeilen) => {
    const erwartet = zeilen.map(({ betrag, prozent }) => (prozent === undefined ? [betrag] : [betrag, prozent]));
    const einmal = oeffnen(speichern(eingeben(zeilen), "brutto"));
    expect(sichtbar(einmal)).toEqual(erwartet);
    expect(sichtbar(oeffnen(speichern(einmal, "brutto")))).toEqual(erwartet);
  });

  it("zufällige Belege: jedes Brutto und jede Entnahme bleibt, die Summe je Satz ist die Steuer des Belegs", () => {
    let seed = 3608;
    const zufall = (limit: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed >>> 8) % limit;
    };
    for (let lauf = 0; lauf < 400; lauf++) {
      const zeilen = Array.from({ length: 2 + zufall(6) }, (_, i) => ({
        betrag: formatDecimal((i % 2 ? -1 : 1) * (500 + zufall(20_000))),
        satz: zufall(4) ? 1900 : 700,
        ...(zufall(2) ? { prozent: String(5 + zufall(90)) } : zufall(4) ? {} : { category: "privatentnahme" }),
      }));
      const positionen = eingeben(zeilen);
      const beleg = speichern(positionen, "brutto");
      const geoeffnet = oeffnen(beleg);
      const fall = JSON.stringify(zeilen);
      // Mit nur einem Vorzeichen gilt die Teilung zwischen Betrieb und freier Entnahme (#1976), die einen Cent verschieben kann
      const gemischt = (satz: number) => gemischteVorzeichen(zeilen.filter((z) => z.satz === satz).map((z) => (z.betrag.startsWith("-") ? -1 : 1)));
      const brutto = (liste: readonly { satz: number; betrag: string }[]) => liste.filter((z) => gemischt(z.satz)).map((z) => z.betrag);
      expect(brutto(geoeffnet.filter((p) => p.parentKey === null).map((p) => ({ satz: p.taxRate, betrag: p.betrag }))), fall).toEqual(brutto(zeilen));
      const entnahmen = positionenFuerSpeichern(positionen, "brutto").filter((p) => p.parentId !== null);
      expect(
        beleg.positionen.filter((p) => p.parentId != null).map((p) => [p.net, p.tax]),
        fall,
      ).toEqual(entnahmen.map((p) => [p.net, p.tax]));
      for (const satz of beleg.saetze) {
        const summe = beleg.positionen.filter((p) => p.taxRate === satz.taxRate).reduce((s, p) => s + p.tax, 0);
        expect(summe, fall).toBe(satz.tax);
      }
    }
  });

  it("eine abweichende Steuer laut Beleg verschiebt die Positionen nur um die Abweichung", () => {
    const beleg = speichern(eingeben([{ betrag: "119,00" }, { betrag: "-117,81" }]), "brutto", { 1900: "0,21" });
    expect(beleg.positionen.map((p) => p.tax)).toEqual([1_901, -1_880]);
    expect(abweichendeSteuer(beleg.positionen, beleg.saetze, false, true).map((s) => s.tax)).toEqual([21]);
  });
});

describe("Entwürfe, die Haben vor #3608 ohne Steuer je Position gespeichert hat", () => {
  /** So stand der Beleg aus dem Issue in der Datenbank: richtiges Netto, 0 € Steuer an jeder Position des Satzes */
  const ohneSteuer = (tax: number) => ({
    positionen: speichern(eingeben(beispiel), "brutto").positionen.map((p) => ({ ...p, tax: 0 })),
    saetze: [{ taxRate: 1900, net: 2_520, tax, originalNet: null, originalTax: null }],
  });

  // 0 € Steuer am Satz steht dort, wenn der Beleg mit den falsch angezeigten Beträgen noch einmal gespeichert wurde
  it.each([479, 0])("öffnen wieder mit den eingegebenen Beträgen (Steuer des Satzes %i Cent)", (tax) => {
    const beleg = ohneSteuer(tax);
    const geoeffnet = oeffnen(beleg);
    expect(sichtbar(geoeffnet)).toEqual([["59,99", "70"], ["-30,00"]]);
    expect(abweichendeSteuer(beleg.positionen, beleg.saetze, false, false)).toEqual([]);
    expect(speichern(geoeffnet, "brutto").positionen.map((p) => [p.net, p.tax])).toEqual([
      [1_513, 287],
      [3_528, 671],
      [-2_521, -479],
    ]);
  });

  it("lassen Belege in Ruhe, deren Satz keine Steuer oder nur ein Vorzeichen hat", () => {
    const zeile = (net: number, taxRate: number): GespeichertePosition => ({
      category: "telefon",
      ownAccountId: null,
      description: "",
      taxRate,
      net,
      tax: 0,
      originalNet: null,
    });
    const satz = (net: number, taxRate: number): GespeicherterSatz => ({ taxRate, net, tax: 0, originalNet: null, originalTax: null });
    expect(sichtbar(oeffnen({ positionen: [zeile(5_000, 0), zeile(-2_000, 0)], saetze: [satz(3_000, 0)] }))).toEqual([["50,00"], ["-20,00"]]);
    expect(sichtbar(oeffnen({ positionen: [zeile(5_000, 1900), zeile(2_000, 1900)], saetze: [satz(7_000, 1900)] }))).toEqual([["50,00"], ["20,00"]]);
  });
});
