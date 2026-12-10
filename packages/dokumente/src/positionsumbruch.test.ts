import { execFileSync, spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { buildDeliveryNotePdf } from "./order.ts";
import { renderInvoicePdf } from "./pdf.ts";
import { buildQuotePdf } from "./quote.ts";
import { sampleDocument } from "./samples.ts";
import type { InvoiceDocument } from "./types.ts";

const belege: [string, (doc: InvoiceDocument) => Uint8Array][] = [
  ["Rechnung klassisch", renderInvoicePdf],
  ["Rechnung Modern", (doc) => renderInvoicePdf({ ...doc, layout: { id: "modern" } })],
  ...(["atelier", "elegant"] as const).map(
    (id): [string, (doc: InvoiceDocument) => Uint8Array] => [
      id,
      (doc) => renderInvoicePdf({ ...doc, layout: { id, optionen: { fuss: "rechts" } } }),
    ],
  ),
  ["Angebot", (doc) => buildQuotePdf({ ...doc, validUntil: "2026-10-31" })],
  [
    "Lieferschein",
    (doc) => buildDeliveryNotePdf({ ...doc, date: doc.issueDate, deliveryDate: doc.issueDate, reference: { kind: "rechnung", number: doc.number, issueDate: doc.issueDate } }),
  ],
];

const urlTeile = ["https://", "server.", "example/", ...Array<string>(10).fill("verzeichnis/"), "datei.pdf"];

describe.skipIf(spawnSync("pdftotext", ["-v"]).status !== 0)("Überbreite Wörter in der Positionsspalte (#2845)", () => {
  it.each(belege)("%s behält Bezeichnung, Liste und URL links von der Menge", (_name, render) => {
    const doc = sampleDocument();
    doc.lines[0]!.description = "W".repeat(100);
    doc.lines[0]!.detail = `- **${"Z".repeat(100)}**\n- ${urlTeile.join("")}\n- Kurzer Suchbegriff`;
    const xml = execFileSync("pdftotext", ["-bbox", "-", "-"], { input: render(doc), encoding: "utf8" });
    const woerter = [...xml.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="[\d.]+">([^<]+)<\/word>/g)].map((m) => ({
      links: Number(m[1]), oben: Number(m[2]), rechts: Number(m[3]), text: m[4]!,
    }));
    const menge = woerter.find((wort) => wort.text.toLowerCase() === "menge")!;
    for (const zeichen of ["W", "Z"]) {
      const stuecke = woerter.filter((wort) => wort.text.replaceAll("\u200b", "").startsWith(zeichen.repeat(2)));
      expect(stuecke.map((wort) => wort.text.replaceAll("\u200b", "")).join("")).toBe(zeichen.repeat(100));
      expect(Math.max(...stuecke.map((wort) => wort.rechts))).toBeLessThan(menge.links);
      expect(new Set(stuecke.map((wort) => wort.oben)).size).toBeGreaterThan(1);
    }
    const url = woerter.filter((wort) => /https|server|example|verzeichnis|datei\.pdf/.test(wort.text) && wort.oben > menge.oben && wort.links < menge.links);
    expect(url.map((wort) => wort.text.replaceAll("\u200b", "")).join("")).toBe(urlTeile.join(""));
    for (const wort of url) {
      expect(wort.rechts).toBeLessThan(menge.links);
      expect(wort.text.replaceAll("\u200b", "")).toMatch(/(?:[./]|datei\.pdf)$/);
    }
    expect(woerter.some((wort) => wort.text === "Suchbegriff")).toBe(true);
  });
});
