import { describe, expect, it } from "vitest";
import {
  planExportAusgenommen,
  planExportHerkunft,
  planExportHinweise,
  planExportZeilen,
  planKopf,
  planTitel,
  planToCsv,
  type PlanExport,
} from "./bwa-plan-export.ts";
import { PLAN_KOSTENARTEN, planMonate } from "./bwa-plan.ts";
import type { PlanZeile } from "./bwa-plan-zeilen.ts";

/* Export der Planung (#1611): Kopf, Tabelle, Planherkunft, „Nicht eingeplant“ und CSV. Alle Daten sind erfunden. */

const zeile = (teil: Partial<PlanZeile> & Pick<PlanZeile, "kostenart" | "betraege">): PlanZeile => ({
  herkunft: "hand",
  herkunftId: null,
  bezeichnung: "",
  basis: null,
  ausgenommen: null,
  ...teil,
});
const zeitraum = { von: "2026-07-01", bis: "2027-06-30" };
const jeMonat = (betrag: number) => Array.from({ length: 12 }, () => betrag);

const beispiel: PlanExport = {
  art: "plan",
  form: "form43",
  firma: "Muster; Design",
  jahr: "2026/27",
  zeitraum,
  monate: planMonate(zeitraum),
  basis: { von: "2025-07-01", bis: "2026-06-30" },
  verteilung: "saisonal",
  regler: 500,
  reglerJeKostenart: {},
  zeitraumGeaendert: false,
  stand: "2026-07-03",
  zeilen: [
    zeile({ kostenart: "erloese", betraege: jeMonat(100_050) }),
    zeile({ kostenart: "raum", bezeichnung: "Miete Büro", betraege: jeMonat(40_000) }),
    zeile({ kostenart: "raum", bezeichnung: "=Lager", betraege: jeMonat(5_000), ausgenommen: "Vertrag endet" }),
  ],
};
const kopf = (e: PlanExport, label: string) => planKopf(e).find((k) => k.label === label)?.wert;

describe("Kopf der Planung", () => {
  it("nennt Plan oder Vorschlag mit dem Wirtschaftsjahr", () => {
    expect(planTitel(beispiel)).toBe("Plan 2026/27");
    expect(planTitel({ ...beispiel, art: "vorschlag" })).toBe("Vorschlag 2026/27");
  });

  it("nennt Regler für alles und nur abweichende je Kostenart", () => {
    expect(kopf(beispiel, "Veränderung")).toMatch(/^gesamt \+5,0\s%$/);
    expect(kopf({ ...beispiel, reglerJeKostenart: { raum: 300, kfz: 500 } }, "Veränderung")).toMatch(/^gesamt \+5,0\s%, Raumkosten \+3,0\s%$/);
    expect(kopf({ ...beispiel, regler: 0 }, "Veränderung")).toBe("keine");
    // Das Feld nimmt zwei Nachkommastellen an, die Seite zeigt sie auch
    expect(kopf({ ...beispiel, regler: 225, reglerJeKostenart: { raum: -4 } }, "Veränderung")).toMatch(/^gesamt \+2,25\s%, Raumkosten -0,04\s%$/);
    expect(kopf({ ...beispiel, regler: 0, reglerJeKostenart: { raum: -250 } }, "Veränderung")).toMatch(/Raumkosten -2,5\s%$/);
  });

  it("nennt Verteilung, Stand und eine fehlende Firma", () => {
    expect(kopf(beispiel, "Verteilung")).toBe("wie bisher gebucht");
    expect(kopf({ ...beispiel, verteilung: "gleichmaessig" }, "Verteilung")).toBe("gleichmäßig auf die Monate");
    expect(kopf(beispiel, "Stand")).toBe("03.07.2026");
    expect(kopf({ ...beispiel, firma: "" }, "Firma")).toBe("–");
  });

  it("weist auf einen Vorschlag und auf ein geändertes Wirtschaftsjahr hin", () => {
    expect(planExportHinweise(beispiel)).toEqual(["Beträge ohne Umsatzsteuer. Der Plan bucht nichts."]);
    expect(planExportHinweise({ ...beispiel, art: "vorschlag" })[0]).toContain("noch nicht als Plan angelegt");
    expect(planExportHinweise({ ...beispiel, zeitraumGeaendert: true })[0]).toContain("die Monate passen nicht mehr");
  });
});

describe("Inhalt der Planung", () => {
  it("führt die Herkunft in der Reihenfolge der Tabelle, ohne Ausgenommenes", () => {
    expect(planExportHerkunft(beispiel)).toEqual([
      { zeile: "Erlöse aus betrieblicher Tätigkeit", herkunft: "Von Hand", bezeichnung: "–", betrag: 1_200_600 },
      { zeile: "Raumkosten", herkunft: "Von Hand", bezeichnung: "Miete Büro", betrag: 480_000 },
    ]);
  });

  it("nennt Ausgenommenes mit Grund und Jahresbetrag, ohne Namen nach der Kostenart", () => {
    const ohneNamen = { ...beispiel, zeilen: [zeile({ kostenart: "raum", betraege: jeMonat(100), ausgenommen: "Erstattung" })] };
    expect(planExportAusgenommen(beispiel)).toEqual([{ zeile: "Raumkosten", posten: "=Lager", grund: "Vertrag endet", betrag: 60_000 }]);
    expect(planExportAusgenommen(ohneNamen)).toEqual([{ zeile: "Raumkosten", posten: "Raumkosten", grund: "Erstattung", betrag: 1_200 }]);
  });

  it.each(["form43", "form01"] as const)("%s: Die Monate ergeben das Jahr, die Herkunft ergibt ihre Zeile", (form) => {
    // Jede Kostenart mit eigenem Betrag: Ein falsches Vorzeichen, etwa bei Zinserträgen, fiele sonst nicht auf
    const e = { ...beispiel, form, zeilen: PLAN_KOSTENARTEN.map((kostenart, i) => zeile({ kostenart, betraege: jeMonat(1_001 * (i + 1) ** 2) })) };
    const summe = (betraege: number[]) => betraege.reduce((s, b) => s + b, 0);
    const herkunft = planExportHerkunft(e);
    for (const z of planExportZeilen(e)) {
      expect(summe(z.monate), z.key).toBe(z.jahr);
      if (z.art === "zeile") expect(summe(herkunft.filter((h) => h.zeile === z.label).map((h) => h.betrag)), z.key).toBe(z.jahr);
    }
  });
});

describe("planToCsv", () => {
  const zeilen = planToCsv(beispiel).split("\r\n");

  it("beginnt mit Titel und Kopf, Sonderzeichen in Anführungszeichen", () => {
    expect(zeilen[0]?.replace("\uFEFF", "")).toBe("Plan 2026/27");
    expect(zeilen).toContain('Firma;"Muster; Design"');
  });

  it("führt Jahr und Monate mit ihrem Jahr und auf den Cent", () => {
    const i = zeilen.findIndex((z) => z.startsWith("Position;"));
    expect(zeilen[i]).toMatch(/^Position;Jahr \(EUR\);Jul 2026 \(EUR\);.*;Jan 2027 \(EUR\);.*;Jun 2027 \(EUR\)$/);
    expect(zeilen[i + 1]).toBe(`Erlöse aus betrieblicher Tätigkeit;12006,00${";1000,50".repeat(12)}`);
  });

  it("entschärft Formeln in Namen vom Nutzer und lässt leere Teile weg", () => {
    expect(zeilen.find((z) => z.includes("Vertrag endet"))).toBe("Raumkosten;'=Lager;Vertrag endet;600,00");
    const leer = planToCsv({ ...beispiel, zeilen: [] });
    expect(leer).not.toContain("Planherkunft");
    expect(leer).not.toContain("Nicht eingeplant");
  });
});
