import { type Letterhead, RenderLimitError, RenderProcessError, ZeichenFehler } from "@haben/dokumente";
import { describe, expect, it } from "vitest";
import { mitErsatzversuch } from "./layout-setzen.ts";

/** Setzt der Reihe nach, was in `versuche` steht, und merkt sich, ob mit Ersatzzeichen */
function setzer(...versuche: (Error | string)[]) {
  const ersatzzeichen: (boolean | undefined)[] = [];
  const build = async (doc: Letterhead) => {
    ersatzzeichen.push(doc.ersatzzeichen);
    const ergebnis = versuche[ersatzzeichen.length - 1];
    if (ergebnis instanceof Error) throw ergebnis;
    return ergebnis;
  };
  return { build, ersatzzeichen };
}

const inDerNummer = new ZeichenFehler("Haben kann das Zeichen „東“ (U+6771) nicht drucken. Es steht in „2026-東“. Bitte ändere es dort.");

describe("Zweiter Versuch mit Ersatzzeichen (#4418, #4573)", () => {
  it("folgt nur auf ein Zeichen ohne Glyphe", async () => {
    const { build, ersatzzeichen } = setzer(inDerNummer, "PDF");
    await expect(mitErsatzversuch({}, build)).resolves.toBe("PDF");
    expect(ersatzzeichen).toEqual([undefined, true]);
    const abbruch = new RenderProcessError("Der Render-Prozess wurde unerwartet beendet.");
    const einmal = setzer(abbruch, "PDF");
    await expect(mitErsatzversuch({}, einmal.build)).rejects.toBe(abbruch);
    expect(einmal.ersatzzeichen).toEqual([undefined]);
  });

  it.each([
    new ZeichenFehler("Haben kann das Zeichen „京“ (U+4EAC) nicht drucken. Es steht in „京 GmbH“ (Anschrift des Empfängers). Bitte ändere es dort."),
    new RenderProcessError("Der Render-Prozess wurde unerwartet beendet."),
    new RenderLimitError("Das Rendern hat das Zeitlimit von 120 Sekunden überschritten."),
  ])("scheitert auch er, gilt sein Fehler, nicht der zur Nummer, die niemand ändern kann: %s", async (zweiter) => {
    await expect(mitErsatzversuch({}, setzer(inDerNummer, zweiter).build)).rejects.toBe(zweiter);
  });
});
