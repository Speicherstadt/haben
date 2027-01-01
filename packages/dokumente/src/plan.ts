import {
  formatDecimal,
  formatGanzeEuro,
  formatTausendEuro,
  planExportAusgenommen,
  planExportHerkunft,
  planExportHinweise,
  planExportZeilen,
  planKopf,
  planMonatText,
  planTitel,
  type PlanExport,
} from "@haben/core";
import { formatDate } from "./format.ts";
import { renderBlattPdf } from "./pdf.ts";

/*
 * Planung als PDF/A-3b (#1611), quer auf A4: auf der ersten Seite die Tabelle mit allen Monaten, danach Planherkunft, „Nicht
 * eingeplant“ und Hinweise. Inhalt und Texte kommen aus @haben/core (bwa-plan-export.ts); hier wird nur formatiert,
 * templates/plan.typ setzt. Monate stehen in ganzen Euro: Mit Cent passt die Form 01 nicht auf eine Seite.
 */

/** Ab diesem Monatsbetrag steht die Tabelle in TEUR: Siebenstellige Monate lassen den Positionen keinen Platz, und die Form 01 liefe auf eine zweite Seite */
const TEUR_AB = 100_000_000;

/** Druckfertige Texte für templates/plan.typ */
export function planPdfData(e: PlanExport) {
  const titel = planTitel(e);
  const herkunft = planExportHerkunft(e).map((h) => [h.zeile, h.herkunft, h.bezeichnung, formatDecimal(h.betrag)]);
  const ausgenommen = planExportAusgenommen(e).map((a) => [a.zeile, a.posten, a.grund, formatDecimal(a.betrag)]);
  const zeilen = planExportZeilen(e);
  const inTausend = zeilen.some((z) => z.monate.some((betrag) => Math.abs(betrag) >= TEUR_AB));
  const [jahr, monat] = inTausend ? [formatTausendEuro, formatTausendEuro] : [formatDecimal, formatGanzeEuro];
  return {
    docTitle: e.firma ? `${titel} ${e.firma}` : titel,
    author: e.firma,
    title: titel,
    untertitel: e.art === "plan" ? "Planung" : "Noch nicht als Plan angelegt",
    kopf: planKopf(e),
    spalten: ["Position", inTausend ? "Jahr (TEUR)" : "Jahr", ...e.monate.map((m) => planMonatText(m))],
    zeilen: zeilen.map((z) => ({ art: z.art, zellen: [z.label, jahr(z.jahr), ...z.monate.map(monat)] })),
    einheit: inTausend
      ? "Alle Beträge dieser Tabelle in TEUR (tausend Euro), gerundet; Summen können deshalb leicht abweichen."
      : "Jahr in Euro und Cent, Monate in ganzen Euro; ihre Summe kann deshalb um wenige Euro vom Jahr abweichen.",
    // `frei`: Spalten mit Text vom Nutzer, der auch ohne Leerzeichen umbrechen muss
    teile: [
      { titel: "Planherkunft", spalten: ["Zeile", "Herkunft", "Bezeichnung", "Jahr (EUR)"], frei: [2], zeilen: herkunft },
      { titel: "Nicht eingeplant", spalten: ["Zeile", "Posten", "Grund", "Jahr (EUR)"], frei: [1, 2], zeilen: ausgenommen },
    ].filter((teil) => teil.zeilen.length > 0),
    hinweise: planExportHinweise(e),
    erstellt: `Erstellt am ${formatDate(e.stand)}`,
  };
}

export function buildPlanPdf(e: PlanExport): Promise<Uint8Array> {
  return renderBlattPdf("plan.typ", planPdfData(e), e.stand, "Planung", {});
}
