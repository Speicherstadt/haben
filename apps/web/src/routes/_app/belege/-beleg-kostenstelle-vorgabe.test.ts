import { describe, expect, it, vi } from "vitest";
import { betraegeDerEingabe, positionenDerEingabe } from "../../../server/modules/belege/beleg-eingabe.ts";
import { positionenAusDetail } from "./-beleg-laden.ts";
import { aenderePositionen, neuePosition, type PositionState } from "./-beleg-positionen.ts";
import { neuePositionenWieVorige } from "./-beleg-positionen-vorige.ts";
import { documentFieldErrors, documentFigures, documentInput } from "./-beleg-pruefung.ts";
import { restErgaenzen } from "./-beleg-steuer-gehalten.ts";
import { abgeschickt, detail, felder, stand } from "./-beleg-steuer-testhilfe.ts";

// beleg-eingabe.ts rechnet ohne Datenbank, holt aber über positionen.ts den Client; ohne DATABASE_URL (Testteil der CI)
// schlüge schon der Import fehl
vi.mock("../../../server/db/index.ts", () => ({ db: {}, schema: {} }));

const KFZ = "11111111-1111-4111-8111-111111111111";
const NORD = "22222222-2222-4222-8222-222222222222";

/** Ein Beleg, über die REST-API mit Kostenstelle hochgeladen und noch ohne Beträge, im Formular geöffnet (#3501) */
function geoeffnet(): PositionState[] {
  const leer = { category: null, ownAccountId: null, description: "", taxRate: 1900, net: 0, tax: 0, originalNet: null };
  return positionenAusDetail([{ ...leer, kost1Id: KFZ, kost2Id: NORD }], [], false, "brutto");
}

/** Was der Server aus dem abgeschickten Formular an Positionen und Beträgen je Satz speichert */
function gespeichert(positionen: PositionState[]) {
  const eingabe = abgeschickt(positionen, {}, "brutto").eingabe as unknown as Parameters<typeof betraegeDerEingabe>[0];
  const amounts = betraegeDerEingabe(eingabe);
  return { amounts, positionen: positionenDerEingabe(eingabe, amounts) };
}

/** Fehler an den Kategorien, die das Buchen aufhalten */
function kategorieFehler(positionen: PositionState[]) {
  const z = stand(positionen, {}, "brutto");
  const fehler = documentFieldErrors(felder, z, documentFigures(felder, z, detail(), false));
  return Object.entries(fehler).flatMap(([feld, text]) => (feld.startsWith("position-kategorie-") && text ? [text] : []));
}

describe("Belegformular nach einem Upload mit Kostenstelle (#3501)", () => {
  it("nur Kopffelder gespeichert: die Kostenstelle bleibt an der einen leeren Position, ohne Satz zu 0,00 €", () => {
    const { amounts, positionen } = gespeichert(geoeffnet());
    expect(amounts).toEqual([]);
    expect(positionen).toMatchObject([{ category: null, net: 0, tax: 0, kost1Id: KFZ, kost2Id: NORD }]);
    expect(positionen).toHaveLength(1);
  });

  it("Kategorie und Betrag eingetragen: eine Position mit der Kostenstelle", () => {
    const [leer] = geoeffnet();
    const { amounts, positionen } = gespeichert(aenderePositionen([leer!], leer!.key, { category: "kfzBetrieb", betrag: "119,00" }, "brutto"));
    expect(amounts).toMatchObject([{ taxRate: 1900, net: 10_000, tax: 1_900 }]);
    expect(positionen).toMatchObject([{ category: "kfzBetrieb", net: 10_000, tax: 1_900, kost1Id: KFZ, kost2Id: NORD }]);
    expect(positionen).toHaveLength(1);
  });

  it("„Rest als Position“: die leere Position hält das Buchen nicht auf, wie ohne Kostenstelle", () => {
    const mitRest = (leer: PositionState[]) => {
      const { neu } = restErgaenzen(leer, {}, new Set(), "119,00", 11_900, "brutto", false);
      return [...leer, { ...neu!, category: "kfzBetrieb" as const }];
    };
    expect(kategorieFehler(mitRest([neuePosition([], 1900)]))).toEqual([]);
    const positionen = mitRest(geoeffnet());
    expect(kategorieFehler(positionen)).toEqual([]);
    expect(gespeichert(positionen).positionen).toMatchObject([{ category: "kfzBetrieb", net: 10_000, kost1Id: KFZ, kost2Id: NORD }]);
  });

  it("öffnet ohne Betrag wie ein leerer Beleg; eine Position zu 0,00 € mit Kategorie oder Beschreibung zeigt ihn weiter", () => {
    expect(geoeffnet()).toMatchObject([{ betrag: "", kost1Id: KFZ, kost2Id: NORD }]);
    const null_ = { category: null, ownAccountId: null, kost1Id: KFZ, description: "", taxRate: 1900, net: 0, tax: 0, originalNet: null };
    for (const echte of [
      { ...null_, category: "kfzBetrieb" },
      { ...null_, description: "Kulanz" },
      { ...null_, kost1Id: null },
    ]) {
      expect(positionenAusDetail([echte], [], false, "brutto")).toMatchObject([{ betrag: "0,00" }]);
    }
  });

  it("ein Betrag ohne Kategorie, etwa aus einer E-Rechnung, bleibt im Feld, ebenso eine Steuer ohne Netto; nur KOST2 öffnet leer", () => {
    const zeile = { category: null, ownAccountId: null, kost1Id: null, kost2Id: NORD, description: "", taxRate: 1900, net: 0, tax: 0, originalNet: null };
    const betrag = (abweichend: Partial<Omit<typeof zeile, "ownAccountId">> & { ownAccountId?: string }) =>
      positionenAusDetail([{ ...zeile, ...abweichend }], [], false, "brutto")[0]!.betrag;
    expect(betrag({})).toBe("");
    expect(betrag({ net: 10_000, tax: 1_900 })).toBe("119,00");
    expect(betrag({ net: 10_000 })).toBe("100,00");
    expect(betrag({ tax: 1_900 })).toBe("19,00");
    expect(betrag({ ownAccountId: "33333333-3333-4333-8333-333333333333" })).toBe("0,00");
  });

  it("ohne Betrag gespeichert: auch nur KOST2 und der gewählte Satz bleiben, eine abgewählte Kostenstelle nicht", () => {
    const [leer] = geoeffnet();
    const nurKost2 = aenderePositionen([leer!], leer!.key, { kost1Id: "", taxRate: 700 }, "brutto");
    expect(gespeichert(nurKost2)).toMatchObject({ amounts: [], positionen: [{ category: null, taxRate: 700, net: 0, kost1Id: null, kost2Id: NORD }] });
    expect(gespeichert(aenderePositionen([leer!], leer!.key, { kost1Id: "", kost2Id: "" }, "brutto"))).toEqual({ amounts: [], positionen: [] });
  });

  it("„Position hinzufügen“: die neue übernimmt die Kostenstelle, die leere davor wird nicht gespeichert", () => {
    const [leer] = geoeffnet();
    const [neu] = neuePositionenWieVorige([leer!], 1900);
    const positionen = aenderePositionen([leer!, neu!], neu!.key, { category: "kfzBetrieb", betrag: "119,00" }, "brutto");
    expect(kategorieFehler(positionen)).toEqual([]);
    const { positionen: danach } = gespeichert(positionen);
    expect(danach).toMatchObject([{ category: "kfzBetrieb", net: 10_000, kost1Id: KFZ, kost2Id: NORD }]);
    expect(danach).toHaveLength(1);
  });

  it("eine Abrechnung über einen Zeitraum bekommt keine leere Position, aus ihr ließe sich der Betrag nicht aufteilen", () => {
    const z = stand(geoeffnet(), {}, "brutto");
    const abrechnung = { aufwand: 11_900, zahlungen: [], saldo: null, kostensumme: 11_900, betrag: 11_900 };
    expect(documentInput(felder, z, documentFigures(felder, z, detail(abrechnung), false)).positions).toEqual([]);
  });

  it("Betrag „0,00“ geleert und gespeichert: die Kostenstelle geht nicht verloren", () => {
    const [leer] = geoeffnet();
    const { amounts, positionen } = gespeichert(aenderePositionen([leer!], leer!.key, { betrag: "" }, "brutto"));
    expect(amounts).toEqual([]);
    expect(positionen).toMatchObject([{ category: null, net: 0, kost1Id: KFZ, kost2Id: NORD }]);
  });
});
