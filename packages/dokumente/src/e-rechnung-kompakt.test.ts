import { readdirSync, readFileSync } from "node:fs";
import { readEInvoiceDocument } from "@speicherstadt/einvoice/read-document";
import { describe, expect, it } from "vitest";
import { type ERechnungAbschnitt, eRechnungAnsicht } from "./e-rechnung-ansicht.ts";
import { verschlankt } from "./e-rechnung-kompakt.ts";

const ordner = new URL("../test-fixtures/e-rechnung/", import.meta.url);
const lesen = (name: string) => readFileSync(new URL(name, ordner), "utf8");
const ansicht = (xml: string) => eRechnungAnsicht(readEInvoiceDocument(xml));
const gruppe = (xml: string, bg: string) => verschlankt(ansicht(xml)).alles.abschnitte.find((abschnitt) => abschnitt.bg === bg);

/** Jede Zeichenkette, die die Darstellung zeigt */
function texte(wert: unknown, schluessel = ""): string[] {
  if (typeof wert === "string") return schluessel === "bt" || schluessel === "bg" ? [] : [wert];
  if (wert === null || typeof wert !== "object") return [];
  return Object.entries(wert).flatMap(([name, inneres]) => texte(inneres, name));
}

describe("verschlankt", () => {
  it.each(readdirSync(ordner).filter((name) => name.endsWith(".xml")))("verliert aus %s keinen Wert", (name) => {
    const voll = ansicht(lesen(name));
    const gezeigt = texte(verschlankt(voll)).join("\n");
    // Jede Angabe der vollen Ansicht steht noch da; Zusätze wie Code, Art der Kennung und Regelsatz dürfen entfallen
    const angaben = (abschnitt: ERechnungAbschnitt): string[] => [
      ...abschnitt.zeilen.flatMap((zeile) =>
        zeile.name === "Land" ? [/\(([A-Z]{2})\)$/.exec(zeile.wert)?.[1] ?? zeile.wert] : zeile.wert.split(/ · |\n/).slice(0, 1),
      ),
      ...abschnitt.abschnitte.flatMap(angaben),
    ];
    const fehlt = [voll.alles, ...voll.prozess]
      .flatMap(angaben)
      .filter((wert) => !gezeigt.includes(wert) && !gezeigt.includes(wert.replace(/ \([^()]*\)$/, "")));
    expect(fehlt).toEqual([]);
  });

  it.each(["unterlagen-zugferd.xml", "unterlagen-xrechnung-cii.xml", "unterlagen-xrechnung-ubl.xml"])("zeigt %s als Tabelle und Anschriftenblock", (name) => {
    expect(gruppe(lesen(name), "BG-25")?.positionen?.map((p) => [p.nummer, p.name, p.rechnung, p.betrag])).toEqual([
      ["1", "Softwareentwicklung September", "152 Stunde × 95,00 € · 19 %", "14.440,00 €"],
      ["2", "Reisekosten Hamburg", "1 pauschal × 189,90 € · 19 %", "189,90 €"],
    ]);
    const verkaeufer = gruppe(lesen(name), "BG-4");
    expect(verkaeufer?.kurz).toBe("Erika Mustermann");
    expect(verkaeufer?.text?.slice(0, 2)).toEqual(["Erika Mustermann", "Lindenstraße 12, 10969 Berlin, DE"]);
    // Telefon, E-Mail und Steuernummern je in einer eigenen Zeile
    expect(verkaeufer?.text).toEqual(
      expect.arrayContaining(["+49 30 1234567", "rechnung@mustermann.example", "USt-IdNr. DE123456789", "St.-Nr. 13/345/67890"]),
    );
  });

  it.each(["unterlagen-zugferd.xml", "unterlagen-xrechnung-ubl.xml"])("rechnet in %s die Steuer in die Summen, gleiche Beträge einmal", (name) => {
    expect(gruppe(lesen(name), "BG-22")?.zeilen.map((zeile) => [zeile.name, zeile.wert])).toEqual([
      ["Netto", "14.629,90 €"],
      ["Umsatzsteuer 19 %", "2.779,68 €"],
      ["Gesamt", "17.409,58 €"],
    ]);
    expect(gruppe(lesen(name), "BG-23")).toBeUndefined();
  });

  it.each(["unterlagen-zugferd.xml", "unterlagen-xrechnung-cii.xml", "unterlagen-xrechnung-ubl.xml"])(
    "nennt in %s den Abrechnungszeitraum als Zeile vor der Fälligkeit",
    (name) => {
      const { alles } = verschlankt(ansicht(lesen(name)));
      const faellig = alles.zeilen.findIndex((zeile) => zeile.bt === "BT-9");
      expect(alles.zeilen[faellig - 1]).toMatchObject({ name: "Abrechnungszeitraum", wert: "01.09.2026 – 30.09.2026" });
      expect(JSON.stringify(alles.abschnitte)).not.toContain("BG-14");
    },
  );

  it("nennt eine Lieferanschrift wie beim Käufer nicht noch einmal", () => {
    const lieferung = gruppe(lesen("unterlagen-zugferd.xml"), "BG-13");
    expect([lieferung?.kurz, lieferung?.text]).toEqual(["wie Käufer", ["Lieferanschrift wie beim Käufer"]]);
  });
});
