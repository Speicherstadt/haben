import { EINGEBAUTE_LAYOUTS, layoutVarianten } from "@haben/core";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDunningPdf } from "./dunning.ts";
import { BEISPIEL_PNG } from "./layout-beispiele.ts";
import { renderInvoicePdf } from "./pdf.ts";
import { sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import { lesbar } from "./test-pdf.ts";
import { compileWith, getCompiler } from "./test-compiler.ts";
import { PACKAGE_DIR } from "./typst-compiler.ts";

/*
 * Getaggtes PDF (#2399): Der Titel des Belegs ist eine Überschrift H1, das Logo trägt den Firmennamen als Alternativtext,
 * der GiroCode seinen Namen. Briefpapier und Entwurfsvermerk stehen im Hinter- bzw. Vordergrund der Seite und damit nicht
 * im Strukturbaum. Dass der Titel als Überschrift genau wie der Absatz vorher steht, zeigt der Satzvergleich unten.
 */

const logo = { data: BEISPIEL_PNG, format: "png" as const };
const mahnung = {
  level: 1 as const,
  date: "2026-10-15",
  dueDate: "2026-10-25",
  seller: sampleSeller,
  buyer: sampleBuyer,
  invoice: { number: "2026-034", issueDate: "2026-10-02", dueDate: "2026-10-16" },
  amounts: { open: 119_000, fee: 0, flatFee: 0, interest: 0, interestRate: 0, interestDays: 0, total: 119_000 },
  intro: "Bitte zahlen.",
  closing: "",
};

describe("Strukturbaum der Belege", () => {
  it("Rechnung: Titel als H1 und im Fenster, Logo mit Firmennamen, GiroCode benannt; das Briefpapier ist kein Bild im Baum", async () => {
    const pdf = await renderInvoicePdf({ ...sampleDocument(), logo, background: logo });
    expect(await lesbar(pdf)).toEqual({ h1: ["Rechnung"], bilder: [sampleSeller.name, "GiroCode"], fenstertitel: true });
  });

  it("Mahnung: Titel als H1 und im Fenster, Logo mit Firmennamen", async () => {
    const { h1, bilder, fenstertitel } = await lesbar(await buildDunningPdf({ ...mahnung, logo }));
    expect(h1).toEqual(["Zahlungserinnerung"]);
    expect(fenstertitel).toBe(true);
    expect(bilder[0]).toBe(sampleSeller.name);
    expect(bilder).not.toContain(null);
  });

  const faelle = EINGEBAUTE_LAYOUTS.flatMap((layout) =>
    layoutVarianten(layout).map((optionen) => [`${layout.id} ${JSON.stringify(optionen)}`, { id: layout.id, optionen }] as const),
  );

  // Elegant setzt die Nummer mit in den Betreff, der dann ganz die Überschrift ist
  it.each(faelle)("Layout %s: genau eine H1 mit dem Titel, Titel im Fenster, jedes Bild mit Alternativtext", async (_name, layout) => {
    for (const [pdf, titel] of [
      [await renderInvoicePdf({ ...sampleDocument(), logo, layout }), "Rechnung"],
      [await buildDunningPdf({ ...mahnung, logo, layout }), "Zahlungserinnerung"],
    ] as const) {
      const { h1, bilder, fenstertitel } = await lesbar(pdf);
      expect(fenstertitel).toBe(true);
      expect(h1).toHaveLength(1);
      expect(h1[0]).toMatch(new RegExp(`^${titel}( .+)?$`));
      expect(bilder).toContain(sampleSeller.name);
      expect(bilder).not.toContain(null);
    }
  });
});

const hatPdftotext = spawnSync("pdftotext", ["-v"]).status === 0;

/** Wörter einer Seite mit Lage und Größe (pdftotext -bbox): ein Stück Typst neben den Vorlagen gesetzt, mit deren Imports */
function woerter(typst: string): string[] {
  const compiler = getCompiler();
  const pfad = join(PACKAGE_DIR, "templates", "satzprobe.typ");
  const dir = mkdtempSync(join(tmpdir(), "haben-satzprobe-"));
  compiler.mapShadow(pfad, Buffer.from(typst));
  try {
    writeFileSync(join(dir, "probe.pdf"), compileWith(compiler, pfad, {}, "2026-10-02", "Satzprobe"));
    const xml = execFileSync("pdftotext", ["-bbox", join(dir, "probe.pdf"), "-"], { encoding: "utf8" });
    return [...xml.matchAll(/<word [^>]*>[^<]*<\/word>/g)].map(([wort]) => wort);
  } finally {
    compiler.unmapShadow(pfad);
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!hatPdftotext)("titel-h1 setzt den Titel genau wie den Absatz vorher", () => {
  // Umgebung wie in rechnung.typ und lohnkonto.typ: Grundschrift und Absatzabstände der Vorlage, Text davor und danach
  const umgebung = (titel: string) => `#import "barrierefreiheit.typ": titel-h1
#let semibold(body) = text(font: "IBM Plex Sans SmBld", weight: 600, body)
#set page(width: 120mm, height: 90mm, margin: 10mm)
#set text(font: "IBM Plex Sans", size: 9.5pt, lang: "de")
#set par(leading: 0.55em, spacing: 0.9em)
Max Muster, Musterweg 1, 12345 Musterstadt

${titel}
#v(-1mm)
#text(fill: gray, [Bezug auf Rechnung 2026-001])

Folgetext mit der Tabelle und so weiter.
`;

  it.each([
    ["mit Größe (Rechnung, Mahnung)", "#titel-h1(groesse: 16pt, semibold[Rechnung])", "#semibold(text(size: 16pt)[Rechnung])"],
    [
      "groß in der Schrift von Atelier",
      '#titel-h1(groesse: 36pt, text(font: "Cormorant Garamond")[Rechnung])',
      '#text(font: "Cormorant Garamond", size: 36pt)[Rechnung]',
    ],
    [
      "Titel und Untertitel in einer Zeile (Lohnkonto)",
      "#titel-h1[#semibold(text(size: 14pt)[Lohnkonto 2026])\n#h(3mm)\n#text(fill: gray)[Erika Mustermann]]",
      "#semibold(text(size: 14pt)[Lohnkonto 2026])\n#h(3mm)\n#text(fill: gray)[Erika Mustermann]",
    ],
    [
      "in einer Zelle mit der Nummer daneben (Elegant)",
      "#grid(columns: (1fr, auto), align: (left + bottom, right + bottom), titel-h1(groesse: 11pt, semibold[Rechnung 2026-034]), [02.10.2026])",
      "#grid(columns: (1fr, auto), align: (left + bottom, right + bottom), semibold(text(size: 11pt)[Rechnung 2026-034]), [02.10.2026])",
    ],
  ])("%s", (_name, mitH1, absatz) => {
    const vorher = woerter(umgebung(absatz));
    expect(vorher.length).toBeGreaterThan(10);
    expect(woerter(umgebung(mitH1))).toEqual(vorher);
  });
});
