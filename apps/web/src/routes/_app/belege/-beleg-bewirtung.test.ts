import { formatDecimal, TRINKGELD } from "@haben/core";
import { describe, expect, it } from "vitest";
import {
  type Bewirtungsdaten,
  bewirtungFelder,
  bewirtungFuerSpeichern,
  bewirtungsangaben,
  hinweisImFormular,
  trinkgeldSetzen,
  trinkgeldText,
} from "./-beleg-bewirtung.ts";
import type { DocumentRows } from "./-beleg-felder.ts";
import type { PositionState } from "./-beleg-positionen.ts";
import { documentFieldErrors, documentFigures } from "./-beleg-pruefung.ts";
import { detail, felder, oeffne, stand } from "./-beleg-steuer-testhilfe.ts";

/*
 * Angaben zur Bewirtung im Belegformular (#4055): Trinkgeld als Position zu 0 %, der Abgleich mit dem Beleg und was das
 * Formular speichert. Alle Namen und Beträge sind erfunden.
 */

// Rechnung über 84,00 €: Speisen 62,00 € zu 7 %, Getränke 22,00 € zu 19 %
const rechnung = () =>
  oeffne(
    [
      ["bewirtung", 5_794, 406, 700],
      ["bewirtung", 1_849, 351, 1900],
    ],
    "brutto",
  ).positionen;

const pruefen = (positionen: PositionState[], gesamt = "84,00") => {
  const rows = { ...stand(positionen, {}, "brutto"), gesamt } as DocumentRows;
  const figures = documentFigures(felder, rows, detail(), false);
  return { rest: figures.rest, daneben: figures.trinkgeldDaneben, fehler: documentFieldErrors(felder, rows, figures, "2026-12-22").rest };
};

describe("Trinkgeld im Belegformular", () => {
  it("legt eine Position der Bewirtung zu 0 % an, mit der Kostenstelle der Bewirtung", () => {
    const vorher = rechnung().map((p) => ({ ...p, kost1Id: "vertrieb" }));
    const mit = trinkgeldSetzen(vorher, "6,00", "brutto", {});
    expect(mit).toHaveLength(3);
    expect(mit[2]).toMatchObject({ category: "bewirtung", taxRate: 0, net: 600, betrag: "6,00", description: TRINKGELD, kost1Id: "vertrieb" });
    expect(trinkgeldText(mit)).toBe("6,00");
  });

  it("ändert dieselbe Position, fasst mehrere zusammen und entfernt sie mit dem Betrag", () => {
    const eins = trinkgeldSetzen(rechnung(), "6,00", "brutto", {});
    const zwei = [...eins, { ...eins[2]!, key: eins[2]!.key + 1_000, betrag: "2,50", net: 250 }];
    expect(trinkgeldText(zwei)).toBe(formatDecimal(850));
    const neu = trinkgeldSetzen(zwei, "7", "brutto", {});
    expect(neu.map((p) => p.key)).toEqual(eins.map((p) => p.key));
    expect(neu[2]).toMatchObject({ betrag: "7", net: 700 });
    expect(trinkgeldSetzen(neu, " ", "brutto", {}).map((p) => p.taxRate)).toEqual([700, 1900]);
  });

  it("hält einen unlesbaren Betrag fest, damit das Formular ihn meldet", () => {
    expect(trinkgeldSetzen(rechnung(), "sechs", "brutto", {})[2]).toMatchObject({ betrag: "sechs", net: null });
  });

  it("weicht nicht vom Beleg ab, ob das Trinkgeld auf der Rechnung steht oder nicht", () => {
    expect(pruefen(rechnung())).toEqual({ rest: 0, daneben: 0, fehler: null });
    const mit = trinkgeldSetzen(rechnung(), "6,00", "brutto", {});
    expect(pruefen(mit)).toEqual({ rest: 0, daneben: 600, fehler: null });
    expect(pruefen(mit, "90,00")).toEqual({ rest: 0, daneben: 0, fehler: null });
  });

  it("meldet jede andere Abweichung weiter", () => {
    expect(pruefen(trinkgeldSetzen(rechnung(), "6,00", "brutto", {}), "85,00").fehler).toMatch(/zu viel verteilt/);
    const [speisen] = rechnung();
    expect(pruefen([speisen!]).fehler).toMatch(/noch nicht verteilt/);
  });
});

const doc = { supplierName: "Gasthaus Zur Linde", documentDate: "2026-12-10", serviceFrom: null, currency: "EUR" };
const gespeichert84 = { gross: 8_400, tip: 0, currency: "EUR" };
const fassung = {
  ...{ id: "f1", createdAt: new Date("2026-12-10T20:15:00Z"), createdByName: "Max Mustermann", confirmed: true },
  ...{ occasion: "Relaunch der Website", participants: ["Max Mustermann", "Erika Beispiel, Beispiel GmbH"], place: "Gasthaus Zur Linde", day: "2026-12-10" },
  ...{ gross: 8_400, tip: 0, currency: "EUR" },
};
const daten = (fassungen: (typeof fassung)[] = []): Bewirtungsdaten => ({ fassungen, ich: "Max Mustermann" });

describe("Angaben zur Bewirtung im Formular", () => {
  it("belegt sich selbst als Teilnehmer vor; Ort und Tag folgen dem Beleg, bis man sie ändert", () => {
    const f = bewirtungFelder(doc, daten());
    expect(bewirtungsangaben(f, doc)).toEqual({ occasion: "", participants: ["Max Mustermann"], place: "Gasthaus Zur Linde", day: "2026-12-10" });
    expect(bewirtungsangaben(f, { ...doc, supplierName: "Weinstube", serviceFrom: "2026-12-09" })).toMatchObject({ place: "Weinstube", day: "2026-12-09" });
    expect(bewirtungsangaben({ ...f, place: "Köln", day: "2026-12-08" }, { ...doc, supplierName: "Weinstube" })).toMatchObject({
      place: "Köln",
      day: "2026-12-08",
    });
    const gespeichert = bewirtungFelder(doc, daten([fassung]));
    expect(bewirtungsangaben(gespeichert, { ...doc, supplierName: "Weinstube" }).place).toBe("Weinstube");
  });

  it("liest je Zeile eine Person, ohne leere Zeilen und doppelte Leerzeichen, wie der Server", () => {
    const f = { ...bewirtungFelder(doc, daten()), participants: " Max  Mustermann \n\nErika Beispiel, Beispiel GmbH\r\n" };
    expect(bewirtungsangaben(f, doc).participants).toEqual(["Max Mustermann", "Erika Beispiel, Beispiel GmbH"]);
  });

  it("speichert nur, was jemand eingetragen hat", () => {
    const leer = bewirtungFelder(doc, daten());
    const speichern = (f: typeof leer, d: Bewirtungsdaten, positionen = rechnung(), beleg = doc) => bewirtungFuerSpeichern(f, beleg, d, positionen);
    expect(speichern(leer, daten())).toBeUndefined();
    expect(speichern({ ...leer, occasion: "Relaunch der Website" }, daten())).toMatchObject({ occasion: "Relaunch der Website", place: "Gasthaus Zur Linde" });
    const gespeichert = bewirtungFelder(doc, daten([fassung]));
    expect(speichern(gespeichert, daten([fassung]))).toBeUndefined();
    // Ein anderer Lieferant ändert den Ort mit
    expect(speichern(gespeichert, daten([fassung]), rechnung(), { ...doc, supplierName: "Weinstube" })).toMatchObject({ place: "Weinstube" });
    // Ohne Bewirtung keine Angaben, auch wenn noch welche im Formular stehen
    const buero = rechnung().map((p) => ({ ...p, category: "buero" as const }));
    expect(speichern({ ...leer, occasion: "Relaunch der Website" }, daten(), buero)).toBeUndefined();
  });

  it("weist vor dem Buchen auf das hin, was fehlt, ohne Namen", () => {
    const hinweis = (d: Bewirtungsdaten, positionen = rechnung(), patch = {}, beleg = doc) =>
      hinweisImFormular({ ...bewirtungFelder(doc, d), ...patch }, beleg, d, { jetzt: positionen, geladen: rechnung(), betraege: gespeichert84 });
    expect(hinweis(daten())).toBe("Zur Bewirtung fehlen noch Anlass und mindestens ein Gast.");
    expect(hinweis(daten([fassung]), rechnung(), {}, { ...doc, currency: "CHF" })).toMatch(/seit der Bestätigung geändert/);
    expect(hinweis(daten(), rechnung(), { occasion: "Relaunch", participants: "Max Mustermann\nErika Beispiel" })).toBe(
      "Die Angaben zur Bewirtung sind noch nicht bestätigt.",
    );
    expect(hinweis(daten([fassung]))).toBeNull();
    expect(hinweis(daten([fassung]), rechnung(), { occasion: "Anderer Anlass" })).toMatch(/seit der Bestätigung geändert/);
    expect(hinweis(daten([fassung]), trinkgeldSetzen(rechnung(), "6,00", "brutto", {}))).toMatch(/seit der Bestätigung geändert/);
    expect(
      hinweis(
        daten(),
        rechnung().map((p) => ({ ...p, category: "buero" as const })),
      ),
    ).toBeNull();
  });

  it("gilt auch nach dem Speichern und neuen Laden nicht als bestätigt, wenn sich der Betrag geändert hat", () => {
    const mit = trinkgeldSetzen(rechnung(), "7,00", "brutto", {});
    const neuGeladen = { jetzt: mit, geladen: mit, betraege: { gross: 9_100, tip: 700, currency: "EUR" } };
    const d = daten([fassung]);
    expect(hinweisImFormular(bewirtungFelder(doc, d), doc, d, neuGeladen)).toMatch(/seit der Bestätigung geändert/);
    const bestaetigt = daten([{ ...fassung, gross: 9_100, tip: 700 }, fassung]);
    expect(hinweisImFormular(bewirtungFelder(doc, bestaetigt), doc, bestaetigt, neuGeladen)).toBeNull();
  });
});
