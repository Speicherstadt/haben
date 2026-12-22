import { describe, expect, it } from "vitest";
import { DAV, leseXml, type XmlElement } from "./dav-xml.ts";
import { angefragt, MAX_EIGENSCHAFTEN, MAX_NAMENSZEICHEN } from "./eigenschaften.ts";

/** Anfrage nach 1000 Eigenschaften, die zählt, wie viele davon gelesen werden */
function zaehlendeAnfrage(name: (i: number) => string) {
  const zaehler = { gelesen: 0 };
  const element = (ns: string, elementName: string, children: XmlElement[]): XmlElement => ({ ns, name: elementName, children, text: "" });
  const eigenschaften = Array.from({ length: 1000 }, (_, i) =>
    Object.defineProperty(element("urn:x", "", []), "name", {
      get: () => {
        zaehler.gelesen++;
        return name(i);
      },
    }),
  );
  return { zaehler, anfrage: element(DAV, "propfind", [element(DAV, "prop", eigenschaften)]) };
}

describe("Angefragte Eigenschaften", () => {
  it("nennt jede einmal, mit ihrem Namensraum", () => {
    const anfrage = leseXml('<D:propfind xmlns:D="DAV:" xmlns="urn:x"><D:prop><D:getetag/><a/><a/></D:prop></D:propfind>');
    expect(angefragt(anfrage)).toEqual({ art: "auswahl", namen: ["{DAV:}getetag", "{urn:x}a"] });
  });

  // Jeder Name trägt seinen ganzen Namensraum; alle zu sammeln, ergäbe ein Vielfaches der Anfrage, die der Handler dann ablehnt
  it.each([
    ["mehr Namen als erlaubt", (i: number) => `a${i}`, MAX_EIGENSCHAFTEN + 1],
    ["einem zu langen Namen", () => "a".repeat(MAX_NAMENSZEICHEN), 1],
    ["zusammen zu langen Namen", (i: number) => `a${i}`.padEnd(MAX_NAMENSZEICHEN / 5, "a"), 5],
  ])("hört bei %s auf zu lesen", (_, name, gelesen) => {
    const { zaehler, anfrage } = zaehlendeAnfrage(name);
    const wahl = angefragt(anfrage);
    expect(wahl).toMatchObject({ art: "auswahl", namen: { length: gelesen } });
    expect(zaehler.gelesen).toBe(gelesen);
  });
});
