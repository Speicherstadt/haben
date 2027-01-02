import { PLAN_KOSTENARTEN, planExportZeilen, planMonate, type PlanExport, type PlanZeile } from "@haben/core";
import { spawnSync } from "node:child_process";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildPlanPdf, planPdfData } from "./plan.ts";
import { lesbar } from "./test-pdf.ts";

/* Planung als PDF (#1611): quer auf A4, Tabelle auf der ersten Seite, Herkunft und „Nicht eingeplant“ danach. Alle Daten sind erfunden. */

const zeitraum = { von: "2027-01-01", bis: "2027-12-31" };
const jeMonat = (betrag: number) => Array.from({ length: 12 }, () => betrag);
const zeile = (teil: Partial<PlanZeile> & Pick<PlanZeile, "kostenart" | "betraege">): PlanZeile => ({
  herkunft: "hand",
  herkunftId: null,
  bezeichnung: "",
  basis: null,
  ausgenommen: null,
  ...teil,
});
const beispiel: PlanExport = {
  art: "plan",
  form: "form43",
  firma: "Nordlicht Software GmbH",
  jahr: "2027",
  zeitraum,
  monate: planMonate(zeitraum),
  basis: { von: "2026-01-01", bis: "2026-12-31" },
  verteilung: "gleichmaessig",
  regler: 0,
  reglerJeKostenart: {},
  zeitraumGeaendert: false,
  stand: "2027-01-04",
  zeilen: [
    zeile({ kostenart: "erloese", betraege: jeMonat(123_450) }),
    zeile({ kostenart: "raum", bezeichnung: "Miete", betraege: jeMonat(40_049) }),
    zeile({ kostenart: "raum", bezeichnung: "Lager", betraege: jeMonat(5_000), ausgenommen: "Vertrag endet" }),
  ],
};

function seite(pdf: Uint8Array, nummer: number): string {
  const result = spawnSync("pdftotext", ["-layout", "-f", String(nummer), "-l", String(nummer), "-", "-"], { input: pdf, encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.replace(/\s+/g, " ");
}

describe("Planung als PDF", () => {
  it("rundet Monate auf ganze Euro, das Jahr steht auf den Cent", () => {
    const data = planPdfData(beispiel);
    expect(data.spalten.slice(0, 4)).toEqual(["Position", "Jahr", "Jan", "Feb"]);
    expect(data.zeilen[0]?.zellen.slice(0, 3)).toEqual(["Erlöse aus betrieblicher Tätigkeit", "14.814,00", "1.235"]);
    expect(data.zeilen.find((z) => z.zellen[0] === "Raumkosten")?.zellen.slice(1, 3)).toEqual(["4.805,88", "400"]);
  });

  it("zeigt Tabelle auf Seite 1, Herkunft und Ausgenommenes ab Seite 2", async () => {
    const pdf = await buildPlanPdf(beispiel);
    const groesse = (await PDFDocument.load(pdf)).getPage(0).getSize();
    expect([Math.round(groesse.width), Math.round(groesse.height)]).toEqual([842, 595]);
    expect(seite(pdf, 1)).toContain("Monate in ganzen Euro");
    expect(seite(pdf, 1)).not.toContain("Planherkunft");
    expect(seite(pdf, 2)).toMatch(/Planherkunft .*Raumkosten Von Hand Miete 4\.805,88 .*Nicht eingeplant .*Raumkosten Lager Vertrag endet 600,00 .*Hinweise/);
  });

  const LETZTE = { form43: "Ergebnis ohne Umsatzsteuer", form01: "Vorläufiges Ergebnis" };
  const alleKostenarten = (form: PlanExport["form"], betrag: number): PlanExport => ({
    ...beispiel,
    form,
    zeilen: PLAN_KOSTENARTEN.map((kostenart) => zeile({ kostenart, betraege: jeMonat(betrag) })),
  });
  const groessterMonat = (e: PlanExport) => Math.max(...planExportZeilen(e).flatMap((z) => z.monate.map(Math.abs)));

  // Knapp unter der Grenze sind die Spalten am breitesten; im Minus kommt das Vorzeichen dazu. In TEUR ist wieder Platz
  it.each([
    ["form43", 1, 99_999_900, "ganzen Euro"],
    ["form43", -1, 99_999_900, "ganzen Euro"],
    ["form01", 1, 99_999_900, "ganzen Euro"],
    ["form01", -1, 99_999_900, "ganzen Euro"],
    // Gerundet siebenstellig, also schon zu breit
    ["form01", -1, 99_999_999, "TEUR"],
    ["form01", 1, 99_999_999_999, "TEUR"],
    ["form01", -1, 99_999_999_999, "TEUR"],
  ] as const)("%s, Vorzeichen %i, Monate bis %i Cent: ganze Tabelle auf der ersten Seite, in %s", async (form, vorzeichen, bis, einheit) => {
    const pdf = await buildPlanPdf(alleKostenarten(form, vorzeichen * Math.floor(bis / groessterMonat(alleKostenarten(form, 1)))));
    expect(seite(pdf, 1)).toContain(einheit);
    expect(seite(pdf, 1)).toContain(LETZTE[form]);
    expect(seite(pdf, 2)).toContain("Planherkunft");
  });

  it("wechselt ab 1 Mio. € in einem Monat auf TEUR, auch im Minus; die Herkunft bleibt auf den Cent", () => {
    const mit = (betrag: number) =>
      planPdfData({ ...beispiel, zeilen: [zeile({ kostenart: "erloese", betraege: [betrag, ...Array.from({ length: 11 }, () => 0)] })] });
    expect(mit(99_999_900).zeilen[0]?.zellen.slice(1, 3)).toEqual(["999.999,00", "999.999"]);
    expect(mit(99_999_900).spalten[1]).toBe("Jahr");
    expect(mit(100_000_000).zeilen[0]?.zellen.slice(1, 3)).toEqual(["1.000", "1.000"]);
    expect(mit(-1_234_567_890).zeilen[0]?.zellen.slice(1, 3)).toEqual(["-12.346", "-12.346"]);
    expect(mit(1_234_567_890).spalten[1]).toBe("Jahr (TEUR)");
    expect(mit(1_234_567_890).teile[0]).toMatchObject({
      spalten: ["Zeile", "Herkunft", "Bezeichnung", "Jahr (EUR)"],
      zeilen: [["Erlöse aus betrieblicher Tätigkeit", "Von Hand", "–", "12.345.678,90"]],
    });
  });

  it("warnt vor einem geänderten Wirtschaftsjahr über der Tabelle statt am Ende", async () => {
    const pdf = await buildPlanPdf({ ...beispiel, zeitraumGeaendert: true });
    expect(seite(pdf, 1)).toContain("die Monate passen nicht mehr");
    expect(seite(pdf, 2)).not.toContain("die Monate passen nicht mehr");
  });

  it("lässt leere Teile weg und bleibt ohne sie auf einer Seite", async () => {
    const pdf = await buildPlanPdf({ ...beispiel, zeilen: [] });
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
    expect(seite(pdf, 1)).toContain("Der Plan bucht nichts.");
  });

  it("bricht einen langen Namen ohne Leerzeichen um, ohne Zeichen zu verlieren", async () => {
    const pdf = await buildPlanPdf({ ...beispiel, zeilen: [zeile({ kostenart: "raum", bezeichnung: "X".repeat(160), betraege: jeMonat(100) })] });
    const text = seite(pdf, 2);
    expect(text.match(/X/g)).toHaveLength(160);
    expect(text).not.toContain("X".repeat(160));
    expect(text).toContain("12,00");
  });

  it("nennt den Vorschlag in Überschrift und Fenstertitel", async () => {
    const { h1, fenstertitel } = await lesbar(await buildPlanPdf({ ...beispiel, art: "vorschlag" }));
    expect(fenstertitel).toBe(true);
    expect(h1.map((text) => text.replace(/\s+/g, " "))).toEqual(["Vorschlag 2027 Planung · noch nicht als Plan angelegt"]);
    expect(planPdfData({ ...beispiel, art: "vorschlag" }).docTitle).toBe("Vorschlag 2027 Nordlicht Software GmbH");
  });
});
