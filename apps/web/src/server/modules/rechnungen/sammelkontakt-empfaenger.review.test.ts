import { buildEInvoice } from "@haben/dokumente";
import { sampleDocument } from "@haben/dokumente/samples";
import { describe, expect, it } from "vitest";
import { empfaengerAusXml, empfaengerSchema } from "./sammelkontakt-empfaenger.ts";

/*
 * Angriff über die E-Rechnung (#4484): Name und Anschrift des Käufers bestimmt, wer im Webshop bestellt. Sie werden
 * festgeschrieben und lassen sich nicht mehr berichtigen.
 */
const buyer = { name: "Erika Muster", strasse: "Gartenweg 5", plz: "80331", ort: "München", land: "DE", leitwegId: "991-12345-67" };

/** E-Rechnung, deren Käufername `name` wörtlich im XML steht, samt Zeichenreferenzen */
async function xmlMitName(name: string) {
  const { xml } = await buildEInvoice({ ...sampleDocument({ number: "WS-2001", buyer }), format: "xrechnung-cii" });
  return xml.replaceAll("Erika Muster", () => name);
}

describe("Empfänger aus fremder E-Rechnung", () => {
  it("begrenzt die Länge wie Formular und REST-API", async () => {
    const empfaenger = empfaengerAusXml(await xmlMitName("A".repeat(100_000)));
    expect(empfaenger!.name.length).toBeLessThanOrEqual(200);
  });

  it("lässt keine Steuer- und Richtungszeichen in den Käuferstand", async () => {
    const empfaenger = empfaengerAusXml(await xmlMitName("Erika&#10;=1+1&#13;&#9;Muster&#x202E;gnp"));
    expect(empfaenger!.name).not.toMatch(/[\p{Cc}\p{Cs}\p{Bidi_Control}]/u);
  });
});

describe("Empfänger aus den Angaben der REST-API", () => {
  it("kürzt eine zu lange Anschrift, statt die Übernahme abzulehnen", () => {
    expect(empfaengerSchema.parse({ name: "Erika Muster", strasse: "A".repeat(300) }).strasse).toHaveLength(200);
  });
});
