import {
  inCents,
  PLANPOSTEN_BETRAG_MAX,
  PLANPOSTEN_DATUM_MAX,
  PLANPOSTEN_DATUM_MIN,
  PLANPOSTEN_RHYTHMEN,
  PLANPOSTEN_TEXT_MAX,
  planpostenAbgelaufenAm,
  planpostenPosten,
  type LiquiditaetsPosten,
  type Planposten,
} from "@haben/core";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import type { Kontext } from "./kontext.ts";

/* Planposten (#2760): von Hand eingetragene erwartete Zahlungen. Der Inhaber pflegt sie, die Vorschau liest sie. */

const t = schema.liquidityPlanItems;

const termin = z.iso.date().refine((tag) => tag >= PLANPOSTEN_DATUM_MIN && tag <= PLANPOSTEN_DATUM_MAX, "Prüfe das Jahr.");

export const planpostenSchema = z
  .object({
    /** null legt einen neuen an */
    id: z.uuid().nullable(),
    text: z.string().trim().min(1).max(PLANPOSTEN_TEXT_MAX),
    richtung: z.enum(["ein", "aus"]),
    betrag: inCents(z.number().int().min(1).max(PLANPOSTEN_BETRAG_MAX)),
    ersterTermin: termin,
    rhythmus: z.enum(PLANPOSTEN_RHYTHMEN).nullable(),
    ende: termin.nullable(),
    sicherheit: z.enum(["fest", "erwartet", "geschaetzt"]),
  })
  .refine((p) => p.ende === null || (p.rhythmus !== null && p.ende >= p.ersterTermin), { path: ["ende"], error: "Das Ende liegt vor dem ersten Termin." });

/** Alle Planposten, auch abgelaufene, nach dem ersten Termin */
export async function listPlanposten(): Promise<Planposten[]> {
  const rows = await db.select().from(t).orderBy(asc(t.firstDate), asc(t.text), asc(t.id));
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    richtung: r.direction,
    betrag: r.amount,
    ersterTermin: r.firstDate,
    rhythmus: r.recurrence,
    ende: r.endDate,
    sicherheit: r.certainty,
  }));
}

/** Legt an (`id: null`) oder ändert; liefert die ID */
export async function savePlanposten(actor: string, input: z.input<typeof planpostenSchema>): Promise<string> {
  const { id, text, richtung, betrag, ersterTermin, rhythmus, ende, sicherheit } = planpostenSchema.parse(input);
  const werte = { text, direction: richtung, amount: betrag, firstDate: ersterTermin, recurrence: rhythmus, endDate: ende, certainty: sicherheit };
  return withActor(actor, async (tx) => {
    const [row] = id ? await tx.update(t).set(werte).where(eq(t.id, id)).returning({ id: t.id }) : await tx.insert(t).values(werte).returning({ id: t.id });
    if (!row) throw new UserError("Diesen Planposten gibt es nicht mehr.");
    return row.id;
  });
}

/** Schon gelöscht, etwa in einem zweiten Fenster, ist kein Fehler */
export async function deletePlanposten(actor: string, id: string): Promise<void> {
  await withActor(actor, (tx) => tx.delete(t).where(eq(t.id, id)));
}

export type PlanpostenStand = Planposten & {
  /** Tag des letzten Termins, wenn keiner mehr kommt */
  abgelaufenAm: string | null;
};

export async function planpostenLaden(k: Pick<Kontext, "heute" | "bis">): Promise<{ posten: LiquiditaetsPosten[]; planposten: PlanpostenStand[] }> {
  const planposten = await listPlanposten();
  return {
    posten: planposten.flatMap((p) => planpostenPosten(p, k)),
    planposten: planposten.map((p) => ({ ...p, abgelaufenAm: planpostenAbgelaufenAm(p, k.heute) })),
  };
}
