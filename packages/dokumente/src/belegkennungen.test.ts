import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { buildDunningPdf } from "./dunning.ts";
import { musterMahnung } from "./layout-beispiele.ts";
import { renderInvoicePdf } from "./pdf.ts";
import { sampleDocument, sampleSeller } from "./samples.ts";
import type { Letterhead } from "./types.ts";

function wortkaesten(pdf: Uint8Array) {
  const xml = execFileSync("pdftotext", ["-bbox", "-", "-"], { input: pdf, encoding: "utf8" });
  return [...xml.matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="[\d.-]+">([^<]+)<\/word>/g)].map((m) => ({
    links: Number(m[1]),
    oben: Number(m[2]),
    rechts: Number(m[3]),
    text: m[4]!.replaceAll("\u200b", ""),
  }));
}

type Woerter = ReturnType<typeof wortkaesten>;

function kennung(woerter: Woerter, zeichen: string, anzahl: number, rechts: number) {
  const teile = woerter.filter((w) => w.text.startsWith(zeichen) && [...w.text].every((z) => z === zeichen || z === "."));
  expect(teile.map((w) => w.text.replaceAll(".", "")).join("")).toBe(zeichen.repeat(anzahl));
  for (const w of teile) {
    expect(w.links).toBeGreaterThan(69);
    expect(w.rechts).toBeLessThan(rechts + 0.1);
  }
  return teile;
}

const layouts: [string, Letterhead["layout"]][] = [
  ["Klassisch", undefined],
  ["Modern", { id: "modern" }],
  ["Strukturiert", { id: "strukturiert" }],
  ["Atelier rechts", { id: "atelier", optionen: { fuss: "rechts" } }],
  ["Elegant rechts", { id: "elegant", optionen: { fuss: "rechts" } }],
];

describe.skipIf(spawnSync("pdftotext", ["-v"]).status !== 0)("Überbreite Kennungen auf Belegen (#2876)", () => {
  it.each(layouts)("%s behält Freitext, Überschrift und Artikelnummer im Satzspiegel", (_name, layout) => {
    const doc = sampleDocument({ intro: "W".repeat(100), note: `- **${"Z".repeat(100)}**` });
    doc.lines[0]!.heading = "X".repeat(100);
    doc.lines[0]!.itemNumber = "V".repeat(50);
    doc.lines[0]!.description = "Beratung";
    const woerter = wortkaesten(renderInvoicePdf({ ...doc, layout }));
    const menge = woerter.find((w) => w.text.toLowerCase() === "menge")!;
    const netto = woerter.find((w) => w.text.toLowerCase() === "netto")!;
    const beratung = woerter.find((w) => w.text === "Beratung")!;
    expect(beratung.rechts).toBeLessThan(menge.links);
    for (const zeichen of ["W", "X", "Z"]) kennung(woerter, zeichen, 100, netto.rechts + 5);
    const randspalte = layout?.optionen?.fuss === "rechts";
    kennung(woerter, "V", 50, randspalte ? menge.links : beratung.links);
  });

  it.each(layouts)("%s zeigt die Rechnungsnummer überall vollständig und lässt Platz für das Datum", (_name, layout) => {
    const doc = musterMahnung({ layout }, sampleSeller);
    doc.invoice.number = "M".repeat(100);
    doc.intro = "W".repeat(100);
    doc.closing = `- **${"Z".repeat(100)}**`;
    const woerter = wortkaesten(buildDunningPdf(doc));
    const tabellenkopf = woerter.find((w) => w.text.toLowerCase() === "rechnungsdatum")!;
    const summe = woerter.find((w) => w.text.toLowerCase() === "offener")!;
    const tabelle = woerter.filter((w) => w.oben > tabellenkopf.oben && w.oben < summe.oben);
    const datum = tabelle.find((w) => w.text === "02.09.2026")!;
    kennung(tabelle, "M", 100, datum.links);
    kennung(woerter, "M", layout?.id === "elegant" ? 500 : 400, 540);
    for (const zeichen of ["W", "Z"]) kennung(woerter, zeichen, 100, 540);
  });
});
