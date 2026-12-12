/*
 * Angriffstests der Sicherheitsprüfung zu #2976: Die Finanzamtsliste kommt von außen (download.elster.de) und gelangt
 * in die Ausgabe des Workflows (stdout, dort liest der Runner Workflow-Befehle) und in Issues. Angreifer ist, wer die
 * Antwort der Quelle bestimmt.
 */
import { describe, expect, it } from "vitest";
import { zip } from "../../packages/import/src/sevdesk/export/testzip.ts";
import { FINANZAMTSDATEN_URL } from "../finanzaemter/liste.ts";
import { allgemein, finanzamtsdaten, KOPF } from "../finanzaemter/testdaten.ts";
import type { Ergebnis, Holen } from "./abruf.ts";
import { pruefeFinanzaemter } from "./finanzaemter.ts";
import { issueTitel } from "./issues.ts";
import { nachgestellt } from "./nachgestellt.ts";

const HINTERLEGT = { stand: "01.09.2026", finanzaemter: { "1010": "Saarlouis" } };
const bytes = (text: string) => new TextEncoder().encode(text);
const ok = (xlsx: Uint8Array) => ({ status: 200, bytes: new Uint8Array(xlsx) });

/**
 * Zeilen, die pruefen.ts (`ausgeben`) auf stdout schreibt und die der Runner als Workflow-Befehl liest: Sie beginnen nach
 * Leerraum mit „::“. Erlaubt ist nur das `::warning::` am Anfang einer Warnung.
 */
const eingeschleusteBefehle = (e: Ergebnis) =>
  [
    ...e.warnungen.flatMap((w) => `::warning::${w}`.split(/\r\n|\r|\n/).slice(1)),
    ...e.befunde.flatMap((b) => `\n## ${issueTitel(b)}\n\n${b.text}`.split(/\r\n|\r|\n/)),
  ].filter((zeile) => zeile.trimStart().startsWith("::"));

describe("Finanzamtsliste aus fremder Hand", () => {
  it("schleust über Namen keine Workflow-Befehle in die Ausgabe des Befunds", async () => {
    const xlsx = finanzamtsdaten(
      [KOPF, ["1010", "Saarlouis\n::error title=Angriff::eingeschleust", "KEIN_DELTA"], ["1075", "Homburg\r::add-mask::x", "NEU"]],
      allgemein("01.12.2026"),
    );
    const e = await pruefeFinanzaemter(HINTERLEGT, nachgestellt({ [FINANZAMTSDATEN_URL]: ok(xlsx) }));
    expect(e.befunde).toHaveLength(1);
    expect(eingeschleusteBefehle(e)).toEqual([]);
  });

  it("schleust über den Pfad eines Blatts keine Workflow-Befehle in die Ausgabe der Warnung", async () => {
    // workbook.xml.rels nennt ein Blatt, dessen Pfad Zeilenumbrüche mit Workflow-Befehlen enthält und das fehlt
    const xlsx = zip({
      "xl/sharedStrings.xml": bytes("<sst></sst>"),
      "xl/_rels/workbook.xml.rels": bytes(
        '<Relationships><Relationship Id="rId1" Target="worksheets/x\n::error title=Angriff::eingeschleust\n"/></Relationships>',
      ),
    });
    const e = await pruefeFinanzaemter(HINTERLEGT, nachgestellt({ [FINANZAMTSDATEN_URL]: ok(xlsx) }));
    expect(e.befunde).toEqual([]);
    expect(e.warnungen).toHaveLength(1);
    expect(eingeschleusteBefehle(e)).toEqual([]);
  });

  it("folgt keiner Weiterleitung auf einen anderen Server", async () => {
    // holen verhält sich wie fetch: Ohne redirect: "manual" folgt es der Weiterleitung
    const fremd = "https://angreifer.example/Finanzamtsdaten.xlsx";
    const fremdeListe = finanzamtsdaten([KOPF, ["1010", "Angreifer", "KEIN_DELTA"]], allgemein("01.12.2026"));
    const aufrufe: string[] = [];
    const holen: Holen = async (url, init) => {
      aufrufe.push(url);
      if (url === FINANZAMTSDATEN_URL) {
        const weiter = new Response(null, { status: 302, headers: { location: fremd } });
        return init?.redirect === "manual" ? weiter : holen(fremd, init);
      }
      return new Response(fremdeListe, { status: 200 });
    };
    const e = await pruefeFinanzaemter(HINTERLEGT, holen);
    expect(aufrufe).toEqual([FINANZAMTSDATEN_URL]);
    expect(e.befunde).toEqual([]);
    expect(e.warnungen).toEqual([`Finanzamtsliste: ${FINANZAMTSDATEN_URL} nicht erreichbar (HTTP 302)`]);
  });

  it("entpackt keine Zip-Bombe, sondern warnt", async () => {
    // rund 70 KB gepackt, 70 MiB entpackt: über der Grenze von 64 MiB plus dem Zwanzigfachen der Datei
    const bombe = zip({ "xl/sharedStrings.xml": new Uint8Array(70 * 1024 ** 2), "xl/_rels/workbook.xml.rels": bytes("<Relationships/>") });
    expect(bombe.length).toBeLessThan(1024 ** 2);
    const e = await pruefeFinanzaemter(HINTERLEGT, nachgestellt({ [FINANZAMTSDATEN_URL]: ok(bombe) }));
    expect(e.befunde).toEqual([]);
    expect(e.warnungen).toEqual([expect.stringContaining("entpackt viel größer als gepackt")]);
  });
});
