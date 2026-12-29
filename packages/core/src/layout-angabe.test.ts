import { describe, expect, it } from "vitest";
import { layoutAngabe, logoStellenHinweis } from "./layout-angabe.ts";
import { bekannteLayoutOptionen, EINGEBAUTE_LAYOUTS, layoutLogo, layoutOptionen, logoStelle, optionenZurWahl } from "./layout-katalog.ts";

const wert = (id: string, mehr = {}) => ({ id, name: id, ...mehr });
const option = (id: string, werte: unknown = [wert("a"), wert("b")]) => ({ id, name: id, werte });
const fehler = (roh: unknown) => {
  const ergebnis = layoutAngabe(roh);
  return "fehler" in ergebnis ? ergebnis.fehler : null;
};

describe("Angabe eines eigenen Layouts über sich selbst (#1472)", () => {
  it("liest Stellen des Logos und Optionen", () => {
    const fuss = {
      id: "fuss",
      name: "Fuß",
      werte: [
        { id: "unten", name: "Unten" },
        { id: "seite", name: "Seitlich", logo: ["links"] },
      ],
    };
    const kern = {
      id: "kern",
      name: "Kerndaten",
      werte: [
        { id: "liste", name: "Liste" },
        { id: "breit", name: "Breit", wenn: { fuss: ["unten"] } },
      ],
    };
    expect(layoutAngabe({ logo: ["links", "rechts"], optionen: [fuss, kern] })).toEqual({ angabe: { logo: ["links", "rechts"], optionen: [fuss, kern] } });
    expect(layoutAngabe({ logo: ["links"] })).toEqual({ angabe: { logo: ["links"], optionen: [] } });
  });

  it("nimmt einen einzelnen Wert als Liste: Typst macht aus („links“) ohne Komma keine", () => {
    const gelesen = layoutAngabe({ logo: "links", optionen: option("fuss", wert("a", { wenn: undefined })) });
    expect(gelesen).toMatchObject({ angabe: { logo: ["links"], optionen: [{ id: "fuss", werte: [{ id: "a" }] }] } });
  });

  it.each([
    ["unbekannte Stelle", { logo: ["oben"] }, /^logo\[0\]: Eine Stelle des Logos ist/],
    ["leere Liste der Stellen", { logo: [] }, /^logo: Die Liste ist leer/],
    ["leere Liste der Optionen", { optionen: [] }, /^optionen: Die Liste ist leer/],
    ["Option ohne Werte", { optionen: [option("a", [])] }, /^optionen\[0\]\.werte: Die Liste ist leer/],
    ["Option ohne die Angabe der Werte", { optionen: [{ id: "a", name: "A" }] }, /^optionen\[0\]\.werte: Hier fehlt eine Liste/],
    ["mehr als drei Optionen", { optionen: ["a", "b", "c", "d"].map((id) => option(id)) }, /höchstens 3 Optionen/],
    ["doppelte Option", { optionen: [option("a"), option("a")] }, /Option „a“ gibt es doppelt/],
    ["doppelter Wert", { optionen: [option("a", [wert("x"), wert("x")])] }, /den Wert „x“ doppelt/],
    ["Abhängigkeit von einer späteren Option", { optionen: [option("a", [wert("x", { wenn: { b: ["a"] } })]), option("b")] }, /nur Optionen davor/],
    ["Abhängigkeit von sich selbst", { optionen: [option("a", [wert("x", { wenn: { a: ["x"] } })])] }, /nur Optionen davor/],
    ["Abhängigkeit von einem unbekannten Wert", { optionen: [option("a"), option("b", [wert("x", { wenn: { a: ["z"] } })])] }, /„a“ hat keinen Wert „z“/],
    ["Tippfehler im Feld", { logos: ["links"] }, /Unbekannt: logos/],
    ["ID, die keine ist", { optionen: [option("__proto__")] }, /^optionen\[0\]\.id: Eine ID hat/],
    [
      "Name eines Werts zu lang für den Knopf",
      { optionen: [option("a", [{ id: "x", name: "x".repeat(25) }])] },
      /^optionen\[0\]\.werte\[0\]\.name: Dieser Name hat höchstens 24 Zeichen/,
    ],
    [
      "mehr als drei Werte",
      {
        optionen: [
          option(
            "a",
            ["w", "x", "y", "z"].map((id) => wert(id)),
          ),
        ],
      },
      /^optionen\[0\]\.werte: Eine Option hat höchstens 3 Werte/,
    ],
    ["ID mit Großbuchstaben", { optionen: [option("Fuss")] }, /^optionen\[0\]\.id: Eine ID hat/],
    ["Name fehlt", { optionen: [{ id: "a", werte: [wert("x")] }] }, /^optionen\[0\]\.name: Hier fehlt ein Name/],
    ["keine Angaben", 1, /Hier fehlen die Angaben logo, optionen/],
  ])("lehnt ab: %s", (_was, roh, meldung) => {
    expect(fehler(roh)).toMatch(meldung);
  });

  it("nimmt jedes eingebaute Layout an, das nur nennt, was ein eigenes nennen darf", () => {
    for (const { logo, optionen } of EINGEBAUTE_LAYOUTS) {
      const nurWahl = optionen.map(({ id, name, werte }) => ({
        id,
        name,
        werte: werte.map((w) => ({ id: w.id, name: w.name, ...(w.wenn ? { wenn: w.wenn } : {}), ...(w.logo ? { logo: w.logo } : {}) })),
      }));
      expect(layoutAngabe({ logo, optionen: nurWahl })).toEqual({ angabe: { logo, optionen: nurWahl } });
    }
  });

  it("löst Wahl und Stelle auf wie bei einem eingebauten Layout", () => {
    const angabe = { logo: ["links", "rechts"] as const, optionen: [option("fuss", [wert("unten"), wert("seite", { logo: ["rechts"] })])] as never };
    expect(layoutOptionen(angabe, { fuss: "weg" })).toEqual({ fuss: "unten" });
    expect(logoStelle(angabe, { fuss: "unten" }, "mitte")).toBe("links");
    expect(logoStelle(angabe, { fuss: "seite" }, "links")).toBe("rechts");
    // Ohne Angabe zum Logo geht jede Stelle
    expect(layoutLogo({ optionen: [] }, {})).toEqual(["links", "mitte", "rechts"]);
    expect(bekannteLayoutOptionen({ x: { fuss: "seite", farbe: "rot" }, y: { a: "b" } }, new Map([["x", angabe]]))).toEqual({ x: { fuss: "seite" } });
  });

  it("nennt im Hinweis, welche Stellen gehen und wo das Logo sonst steht", () => {
    expect(logoStellenHinweis("Hausstil", ["links", "rechts"])).toBe(
      "Das Layout „Hausstil“ setzt das Logo nur links oder rechts. Ist „Mitte“ gespeichert, steht es dort links.",
    );
    expect(logoStellenHinweis("Hausstil", ["rechts"])).toBe(
      "Das Layout „Hausstil“ setzt das Logo nur rechts. Ist „Links“ oder „Mitte“ gespeichert, steht es dort rechts.",
    );
    expect(logoStellenHinweis("Hausstil", ["rechts", "links", "mitte"])).toBeNull();
  });

  it("hält die Meldung kurz, auch wenn die Angabe riesige Schlüssel trägt", () => {
    const viele = Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`feld${i}`, 1]));
    const lang = { optionen: [{ id: "a", name: "A", werte: [{ id: "x", name: "X", wenn: { ["k".repeat(9000)]: ["x"] } }] }] };
    for (const roh of [viele, lang]) expect((layoutAngabe(roh) as { fehler: string }).fehler.length).toBeLessThanOrEqual(501);
  });

  it("lässt eine Option ohne wählbaren Wert auch dann weg, wenn ihre ID ein geerbter Name ist", () => {
    const optionen = [
      { id: "a", name: "A", werte: [wert("x"), wert("y")] },
      { id: "constructor", name: "C", werte: [wert("z", { wenn: { a: ["y"] } })] },
    ];
    expect(optionenZurWahl({ optionen }).map((option) => option.id)).toEqual(["a"]);
  });
});
