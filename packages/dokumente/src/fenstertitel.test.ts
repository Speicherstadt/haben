import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildDunningDraftPdf } from "./dunning.ts";
import { withDisplayDocTitle } from "./fenstertitel.ts";
import { buildGesellschafterbeschlussPdf } from "./gesellschafterbeschluss.ts";
import { buildConfirmationPdf, buildDeliveryNotePdf } from "./order.ts";
import { renderInvoiceDraftPdf } from "./pdf.ts";
import { buildQuoteDraftPdf, buildQuotePdf } from "./quote.ts";
import { sampleBuyer, sampleDocument, sampleSeller } from "./samples.ts";
import { lesbar } from "./test-pdf.ts";
import { compileWith } from "./test-compiler.ts";
import { createCompiler } from "./typst-compiler.ts";
import { buildEInvoice } from "./xml.ts";

/*
 * Fenstertitel (#2497): Jedes PDF mit Dokumenttitel lässt das PDF-Programm den Titel statt des Dateinamens zeigen.
 * Rechnung, Mahnung, die Layouts, Lohn, Steuerbescheinigung, Stundennachweis, Hinterlegung und USt-IdNr. prüfen das
 * neben ihrer Überschrift H1 (lesbar), der Render-Prozess in render-client.test.ts; hier die übrigen Arten und wie der
 * Eintrag ins PDF kommt.
 */

const { seller, buyer, lines, totals } = sampleDocument();
const angebot = { number: "AN-2026-007", issueDate: "2026-10-01", validUntil: "2026-10-31", seller, buyer, lines, totals };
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
const beschluss = {
  version: 1 as const,
  year: 2025,
  firma: { name: "Nordlicht GmbH", sitz: "Bremen", registergericht: "Amtsgericht Bremen", registernummer: "HRB 12345 HB" },
  gesellschafter: "Erika Muster",
  ort: "Bremen",
  datum: "2026-06-30",
  fassungDatum: "2026-06-25",
  fassungBezeichnung: "Jahresabschluss",
  abschlussPruefwert: "a".repeat(64),
  bilanzsumme: 2150000,
  jahresergebnis: -100000,
  ergebnisvortrag: -250000,
  neuerVortrag: -350000,
};

describe("Fenstertitel der PDFs (#2497)", () => {
  it.each([
    ["Rechnungsentwurf", async () => (await renderInvoiceDraftPdf(sampleDocument())).pdf],
    ["Angebot", () => buildQuotePdf(angebot)],
    ["Angebotsentwurf", async () => (await buildQuoteDraftPdf(angebot)).pdf],
    ["Auftragsbestätigung", () => buildConfirmationPdf(angebot, "2026-10-05")],
    [
      "Lieferschein",
      () =>
        buildDeliveryNotePdf({
          reference: { kind: "rechnung", number: "2026-034", issueDate: "2026-10-02" },
          deliveryDate: "2026-09-30",
          date: "2026-10-02",
          seller,
          buyer,
          lines,
        }),
    ],
    ["Mahnentwurf", async () => (await buildDunningDraftPdf(mahnung)).pdf],
    ["Gesellschafterbeschluss", () => buildGesellschafterbeschlussPdf(beschluss)],
  ])("%s", async (_art, pdf) => {
    expect((await lesbar(await pdf())).fenstertitel).toBe(true);
  });

  it("ZUGFeRD-Rechnung: genau ein Eintrag, auch nach dem Einbetten von factur-x.xml", async () => {
    const { pdf } = await buildEInvoice(sampleDocument());
    expect((await lesbar(pdf)).fenstertitel).toBe(true);
    expect(
      Buffer.from(pdf)
        .toString("latin1")
        .match(/\/DisplayDocTitle/g),
    ).toHaveLength(1);
  });
});

describe("withDisplayDocTitle", () => {
  const ordner = mkdtempSync(join(tmpdir(), "haben-fenstertitel-"));
  afterAll(() => rmSync(ordner, { recursive: true, force: true }));

  /** Das PDF, wie Typst es schreibt, ohne den Schritt in compileWith */
  function typstPdf(quelle: string): Uint8Array {
    const pfad = join(ordner, "probe.typ");
    writeFileSync(pfad, quelle);
    const typst = createCompiler(ordner);
    const dokument = typst.compile({ mainFilePath: pfad }).result!;
    return new Uint8Array(typst.pdf(dokument, { pdfStandard: "a-3b", creationTimestamp: 1_790_000_000 }));
  }

  const latin1 = (pdf: Uint8Array) => Buffer.from(pdf).toString("latin1");
  /** Alles vor der Querverweistabelle */
  const rumpf = (pdf: Uint8Array) => latin1(pdf).slice(0, latin1(pdf).lastIndexOf("\nxref\n"));
  const mitTitel = '#set document(title: "Rechnung 2026-034 – Übersicht")\n#set text(lang: "de")\nHallo';

  it("setzt die Zeile in die ViewerPreferences des Katalogs, wie Typst bei PDF/UA-1; sonst bleibt alles Byte für Byte", () => {
    const vorher = typstPdf(mitTitel);
    const nachher = withDisplayDocTitle(vorher);
    expect(latin1(nachher)).toMatch(/\/Type \/Catalog[\s\S]*\/ViewerPreferences <<\n {4}\/DisplayDocTitle true\n {4}\/Direction \/L2R\n {2}>>/);
    expect(rumpf(nachher).replace("\n    /DisplayDocTitle true", "")).toBe(rumpf(vorher));
  });

  it("die Querverweistabelle zeigt danach auf jedes Objekt und startxref auf die Tabelle", () => {
    const text = latin1(withDisplayDocTitle(typstPdf(mitTitel)));
    const xref = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1]);
    expect(text.startsWith("xref\n0 ", xref)).toBe(true);
    const offsets = [...text.slice(xref).matchAll(/^(\d{10}) \d{5} n/gm)].map(([, offset]) => Number(offset));
    expect(offsets.length).toBeGreaterThan(5);
    expect(offsets.every((offset, i) => text.startsWith(`${i + 1} 0 obj`, offset))).toBe(true);
  });

  it("dieselbe Eingabe ergibt dasselbe PDF, ein zweiter Aufruf ändert nichts", () => {
    const einmal = withDisplayDocTitle(typstPdf(mitTitel));
    expect(Buffer.from(withDisplayDocTitle(typstPdf(mitTitel))).equals(Buffer.from(einmal))).toBe(true);
    expect(withDisplayDocTitle(einmal)).toBe(einmal);
  });

  it("ohne Dokumenttitel bleibt das PDF, wie es ist, auch über compileWith", async () => {
    const ohne = typstPdf('#set text(lang: "de")\nHallo');
    expect(withDisplayDocTitle(ohne)).toBe(ohne);
    const pfad = join(ordner, "ohne.typ");
    writeFileSync(pfad, "Hallo");
    expect((await lesbar(compileWith(createCompiler(ordner), pfad, {}, "2026-10-02", "Probe"))).fenstertitel).toBe(false);
  });

  it("Objekte hinter dem Katalog rücken in der Querverweistabelle mit nach", async () => {
    // Typst schreibt den Katalog heute zuletzt; steht er früher, müssen die Einträge dahinter wachsen
    const objekte = [
      "<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /Direction /L2R >> >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>",
      "<< /Title (Rechnung 2026-034) /Creator (Typst 0.14.2) >>",
    ];
    let quelle = "%PDF-1.7\n";
    const offsets = objekte.map((inhalt, i) => {
      const offset = quelle.length;
      quelle += `${i + 1} 0 obj\n${inhalt}\nendobj\n`;
      return offset;
    });
    const xref = quelle.length;
    quelle += `xref\n0 ${objekte.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
    quelle += `trailer\n<< /Size ${objekte.length + 1} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF`;

    const text = latin1(withDisplayDocTitle(new TextEncoder().encode(quelle)));
    const neu = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)?.[1]);
    const eintraege = [...text.slice(neu).matchAll(/^(\d{10}) \d{5} n/gm)].map(([, offset]) => Number(offset));
    expect(eintraege.map((offset, i) => text.startsWith(`${i + 1} 0 obj`, offset))).toEqual([true, true, true, true]);
    expect((await lesbar(new TextEncoder().encode(text))).fenstertitel).toBe(true);
  });

  it("bricht ab, wenn das PDF nicht aussieht wie aus Typst", () => {
    expect(() => withDisplayDocTitle(new TextEncoder().encode("%PDF-1.7\n%%EOF"))).toThrow(/Fenstertitel im PDF aus Typst nicht gesetzt/);
  });
});
