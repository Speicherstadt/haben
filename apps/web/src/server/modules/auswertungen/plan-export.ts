import { planMitUebernommenen, planMonate, planTitel, planToCsv, type PlanExport, type PlanVorgaben } from "@haben/core";
import { buildPlanPdf, companyFilename } from "@haben/dokumente";
import { db, type Db, type Tx } from "../../db/index.ts";
import { jahrText } from "../../../lib/jahre.ts";
import { darf } from "../../../lib/rollen.ts";
import { loadCompany, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import type { BwaDatei } from "./bwa-export.ts";
import { planSeite } from "./plan-seite.ts";
import { planbareJahre } from "./plan-speicher.ts";

/*
 * Export der Planung (#1611) als CSV oder PDF: derselbe Plan oder Vorschlag wie auf der Seite (planSeite), Inhalt und Texte aus
 * packages/core/src/bwa-plan-export.ts.
 */

export interface PlanAuswahl {
  jahr: number;
  /** Nur für den Vorschlag: Gibt es einen Plan, zählen sie nicht */
  vorgaben: Pick<PlanVorgaben, "verteilung" | "regler">;
  uebernommen: readonly string[];
}

/** Was in CSV und PDF steht; null ohne Plan und ohne Vorschlag. Den bekommt wie auf der Seite nur der Inhaber: Er nennt Beträge aus Entwürfen */
export async function planExport({ jahr, vorgaben, uebernommen }: PlanAuswahl, heute: string, rolle: string, q: Db | Tx = db): Promise<PlanExport | null> {
  const { plan, vorschlag, form } = await planSeite(jahr, { ...vorgaben, reglerJeKostenart: {} }, darf(rolle, "inhaber"), q);
  const company = await loadCompany(q);
  const allgemein = { form, firma: company.name, jahr: jahrText(jahr, wirtschaftsjahrEinstellung(company)), stand: heute };
  if (plan) {
    const { zeitraum, monate, zeilen, basis, regler, reglerJeKostenart, verteilung, zeitraumGeaendert } = plan;
    return { ...allgemein, art: "plan", zeitraum, monate, zeilen, basis, regler, reglerJeKostenart, verteilung, zeitraumGeaendert };
  }
  const zeitraum = planbareJahre(company, heute).find((w) => w.jahr === jahr);
  if (!vorschlag?.basis || !zeitraum) return null;
  return {
    ...allgemein,
    art: "vorschlag",
    zeitraum: { von: zeitraum.von, bis: zeitraum.bis },
    monate: planMonate(zeitraum),
    zeilen: planMitUebernommenen(vorschlag.zeilen, uebernommen),
    basis: vorschlag.basis,
    ...vorgaben,
    reglerJeKostenart: {},
    zeitraumGeaendert: false,
  };
}

/** „Planung-2027-Muster-GmbH.pdf“, beim Vorschlag „Planung-Vorschlag-2027-…“, damit man beide nicht verwechselt */
export async function planDatei(auswahl: PlanAuswahl, format: "csv" | "pdf", heute: string, rolle: string, q: Db | Tx = db): Promise<BwaDatei | null> {
  const e = await planExport(auswahl, heute, rolle, q);
  if (!e) return null;
  const filename = companyFilename(`Planung-${e.art === "plan" ? e.jahr : planTitel(e)}`, e.firma, format);
  if (format === "csv") return { format, csv: planToCsv(e), filename };
  return { format, pdf: await buildPlanPdf(e), filename };
}
