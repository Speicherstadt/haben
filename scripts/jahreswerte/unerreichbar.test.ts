import { describe, expect, it } from "vitest";
import { issueText, issueTitel, plane } from "./issues.ts";
import { antwort, nachgestellt, netzwerkfehler } from "./nachgestellt.ts";
import type { Norm } from "./normen.ts";
import { pruefeAlles } from "./pruefen.ts";
import { leseStand, SCHLUESSEL, schreibeStand, unerreichbarBefund } from "./unerreichbar.ts";

const norm = (id: string, url: string): Norm => ({ id, norm: `§ ${id}`, url, zweck: "Test", stellen: [], sha256: "a".repeat(64) });
const UST = norm("ustg-13b", "https://www.gesetze-im-internet.de/ustg_1980/__13b.html");
const BGB = norm("bgb-247", "https://www.gesetze-im-internet.de/bgb/__247.html");
const AO = norm("ao-147", "https://www.gesetze-im-internet.de/ao_1977/__147.html");
const HEUTE = new Date(Date.UTC(2026, 5, 1));

describe("Normen in zwei Läufen nicht erreichbar", () => {
  it("meldet erst, wenn dieselbe Norm auch im vorigen Lauf nicht abrufbar war", () => {
    expect(unerreichbarBefund([], ["ustg-13b"], [UST, BGB])).toBeNull();
    expect(unerreichbarBefund(["bgb-247"], ["ustg-13b"], [UST, BGB])).toBeNull();
    const b = unerreichbarBefund(["ustg-13b", "bgb-247"], ["bgb-247", "ustg-13b", "ao-147"], [UST, BGB, AO]);
    expect(b?.schluessel).toBe(SCHLUESSEL);
    expect(b?.titel).toBe("2 Normen seit zwei Läufen nicht geprüft (gesetze-im-internet.de oder Spiegel nicht erreichbar)");
    // In der Reihenfolge von normen.json, mit Link; die nur jetzt fehlende AO-Norm nicht
    expect(b?.text).toContain(`- § ustg-13b: ${UST.url}\n- § bgb-247: ${BGB.url}`);
    expect(b?.text).not.toContain("ao-147");
  });

  it("nennt eine einzelne Norm im Singular", () => {
    expect(unerreichbarBefund(["ustg-13b"], ["ustg-13b"], [UST])?.titel).toBe(
      "1 Norm seit zwei Läufen nicht geprüft (gesetze-im-internet.de oder Spiegel nicht erreichbar)",
    );
  });

  it("legt beim nächsten Lauf kein zweites Issue an und kommentiert nur, wenn sich die Liste ändert", () => {
    const erster = unerreichbarBefund(["ustg-13b"], ["ustg-13b"], [UST, BGB])!;
    const offen = [{ number: 9, title: issueTitel(erster), body: issueText(erster) }];
    // Der Text hat kein Datum und keine Laufnummer: Bei denselben Normen bleibt der Hash im Issue gleich
    expect(plane([unerreichbarBefund(["ustg-13b"], ["ustg-13b"], [UST, BGB])!], offen)[0]).toMatchObject({ art: "unveraendert", nummer: 9 });
    const mehr = unerreichbarBefund(["ustg-13b", "bgb-247"], ["ustg-13b", "bgb-247"], [UST, BGB])!;
    expect(plane([mehr], offen)[0]).toMatchObject({ art: "aktualisieren", nummer: 9 });
  });
});

describe("Stand zwischen den Läufen", () => {
  it("liest, was der vorige Lauf geschrieben hat", () => {
    expect(leseStand(schreibeStand(["ustg-13b", "bgb-247"]))).toEqual(["ustg-13b", "bgb-247"]);
  });

  it("nimmt einen fehlenden oder kaputten Stand als leer", () => {
    expect(leseStand(null)).toEqual([]);
    expect(leseStand("kein json")).toEqual([]);
    expect(leseStand('{"version":1,"normenUnerreichbar":[1,"x"]}')).toEqual([]);
    expect(leseStand('{"version":2,"normenUnerreichbar":["x"]}')).toEqual([]);
  });
});

describe("pruefeAlles mit dem Stand des vorigen Laufs", () => {
  const holen = () =>
    nachgestellt({
      [UST.url]: netzwerkfehler,
      [BGB.url]: antwort(503),
      // 404 ist eine Antwort (Norm aufgehoben), kein Ausfall
      [AO.url]: antwort(404),
    });

  it("gibt die nicht abrufbaren Normen für den nächsten Lauf zurück und meldet ohne vorigen Stand nichts", async () => {
    const { ergebnis, nichtErreichbar } = await pruefeAlles(HEUTE, [UST, BGB, AO], holen(), []);
    expect(nichtErreichbar).toEqual(["ustg-13b", "bgb-247"]);
    expect(ergebnis.befunde.map((b) => b.schluessel)).not.toContain(SCHLUESSEL);
  });

  it("meldet die Normen, die auch im vorigen Lauf fehlten", async () => {
    const { ergebnis } = await pruefeAlles(HEUTE, [UST, BGB, AO], holen(), ["bgb-247"]);
    const b = ergebnis.befunde.find((x) => x.schluessel === SCHLUESSEL);
    expect(b?.text).toContain(BGB.url);
    expect(b?.text).not.toContain(UST.url);
  });
});
