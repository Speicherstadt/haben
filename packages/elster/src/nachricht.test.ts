import { describe, expect, it } from "vitest";
import { checkXml } from "./fake-client.ts";
import { buildNachrichtXml, splitStrasse } from "./nachricht.ts";
import { buildVorauszahlungXml } from "./vorauszahlung.ts";
import { datenartVersionFromXml, hasTestmerker } from "./xml.ts";

const input = {
  steuernummer13: "2893081508152",
  bundesland: "BW",
  absender: { name: "Tris & Co", strasse: "Hauptstraße 12a", plz: "70173", ort: "Stuttgart" },
  betreff: "Antrag auf Herabsetzung der Vorauszahlungen",
  text: "Sehr geehrte Damen und Herren,\n<bitte> herabsetzen.",
  herstellerId: "74931",
  produktVersion: "0.1.0",
  test: true,
};

const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];

describe("Sonstige Nachricht", () => {
  it("baut Kopf, Absender und Inhalt", () => {
    const xml = buildNachrichtXml(input);
    expect(checkXml(xml)).toBeUndefined();
    expect(tag(xml, "Verfahren")).toBe("ElsterNachricht");
    expect(datenartVersionFromXml(xml)).toBe("SonstigeNachrichten_22");
    expect(hasTestmerker(xml)).toBe(true);
    expect(xml).toContain(`<Empfaenger id="F">2893</Empfaenger>`);
    expect(tag(xml, "Strasse")).toBe("Hauptstraße");
    expect(tag(xml, "Hausnummer")).toBe("12");
    expect(tag(xml, "Hausnummernzusatz")).toBe("a");
    expect(tag(xml, "SteuerpflichtigerTyp")).toBe("NichtNatPerson");
    expect(tag(xml, "Name")).toBe("Tris &amp; Co");
    expect(tag(xml, "Text")).toBe("Sehr geehrte Damen und Herren,\n&lt;bitte&gt; herabsetzen.");
  });

  it("sendet als natürliche Person, wenn der Inhaber bekannt ist", () => {
    const xml = buildNachrichtXml({ ...input, person: { idnr: "86095742719", vorname: "Max", name: "Muster" } });
    expect(checkXml(xml)).toBeUndefined();
    expect(tag(xml, "SteuerpflichtigerTyp")).toBe("NatPerson");
    expect(tag(xml, "IdNr")).toBe("86095742719");
    expect(tag(xml, "Name")).toBe("Muster");
    expect(tag(xml, "Vorname")).toBe("Max");
  });

  it("schreibt Text und Namen im Zeichensatz Standard_E_V2 (Eing_sonstNachr-22.xsd)", () => {
    const xml = buildNachrichtXml({
      ...input,
      absender: { ...input.absender, name: "Mustermann IT · Max Mustermann" },
      betreff: "Antrag „Vorauszahlungen“",
      text: "Gewinn 01.01.2026–27.11.2026 … rund 5.000 €",
    });
    expect(tag(xml, "Name")).toBe("Mustermann IT - Max Mustermann");
    expect(tag(xml, "Betreff")).toBe("Antrag &quot;Vorauszahlungen&quot;");
    expect(tag(xml, "Text")).toBe("Gewinn 01.01.2026-27.11.2026 ... rund 5.000 €");
    expect(() => buildNachrichtXml({ ...input, text: "Smiley 🙂" })).toThrow(/„🙂“/);
  });

  // Jahresdokumentationen SonstigeNachrichten 22 und AnpassungVorauszahlung 22, Blatt „Formale Fehler“, nachfolgendesBlank
  it("lässt nach dem Kürzen des Namens auf 72 Zeichen kein Leerzeichen am Ende stehen", () => {
    const absender = { ...input.absender, name: "Ingenieurgesellschaft für Softwareentwicklung und Systemberatung Muster GmbH" };
    const gekuerzt = "Ingenieurgesellschaft für Softwareentwicklung und Systemberatung Muster";
    expect.soft(tag(buildNachrichtXml({ ...input, absender }), "Name")).toBe(gekuerzt);
    const antrag = buildVorauszahlungXml({ ...input, absender, quartal: "Q4", jahr: 2026, begruendung: input.text, heute: "2026-11-27" });
    expect.soft(tag(antrag, "Name")).toBe(gekuerzt);
  });

  it("prüft Betreff, Text und Hausnummer", () => {
    expect(() => buildNachrichtXml({ ...input, betreff: "x".repeat(100) })).toThrow(/Betreff/);
    expect(() => buildNachrichtXml({ ...input, text: " " })).toThrow(/Text/);
    expect(() => buildNachrichtXml({ ...input, absender: { ...input.absender, strasse: "Am Markt" } })).toThrow(/Hausnummer/);
  });

  it("trennt Hausnummern", () => {
    expect(splitStrasse("Musterstraße 1")).toEqual({ strasse: "Musterstraße", hausnummer: "1" });
    expect(splitStrasse("Am Ring 12 - 14")).toEqual({ strasse: "Am Ring", hausnummer: "12", zusatz: "-14" });
    expect(splitStrasse("Allee 3 b")).toEqual({ strasse: "Allee", hausnummer: "3", zusatz: "b" });
    expect(splitStrasse("Postfach")).toBeNull();
  });
});
