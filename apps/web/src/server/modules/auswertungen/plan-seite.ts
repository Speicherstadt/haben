import { gewinnermittlungImZeitraum, wirtschaftsjahrZu, type BwaForm, type PlanVorgaben } from "@haben/core";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { today } from "../../today.ts";
import { loadCompany, wirtschaftsjahrEinstellung } from "../stammdaten/index.ts";
import { planbareJahre, planLaden, type Plan } from "./plan-speicher.ts";
import { planVorschlagen, type PlanVorschlag } from "./plan-vorbelegung.ts";

/*
 * Planungsseite (#1611): der gespeicherte Plan eines Wirtschaftsjahres, sonst der Vorschlag aus der Vorbelegung zum Anlegen.
 */

export interface PlanSeite {
  jahr: number;
  /** Jahre, für die es einen Plan gibt oder sich einer anlegen lässt */
  jahre: number[];
  /** In welchen Zeilen die BWA dieses Jahr zeigt */
  form: BwaForm;
  plan: Plan | null;
  /** Nur ohne Plan, nur in einem planbaren Jahr und nur für wen ihn anlegen darf: Er nennt auch Beträge aus Entwürfen */
  vorschlag: PlanVorschlag | null;
}

export async function planSeite(
  gewaehlt: number | undefined,
  vorgaben: Pick<PlanVorgaben, "verteilung" | "regler" | "reglerJeKostenart">,
  mitVorschlag: boolean,
  q: Db | Tx = db,
): Promise<PlanSeite> {
  const company = await loadCompany(q);
  const jahr = gewaehlt ?? wirtschaftsjahrZu(today(), wirtschaftsjahrEinstellung(company)).jahr;
  const planbar = planbareJahre(company, today());
  const plan = await planLaden(jahr, q);
  const geplant = await q.select({ jahr: schema.businessPlans.fiscalYear }).from(schema.businessPlans);
  const zeitraum = plan?.zeitraum ?? planbar.find((w) => w.jahr === jahr);
  return {
    jahr,
    jahre: [...new Set([...planbar, ...geplant].map((w) => w.jahr))].sort((a, b) => a - b),
    form: zeitraum && gewinnermittlungImZeitraum(company, zeitraum.von, zeitraum.bis) === "bilanz" ? "form01" : "form43",
    plan,
    vorschlag: mitVorschlag && !plan && zeitraum ? await planVorschlagen(jahr, vorgaben, q) : null,
  };
}
