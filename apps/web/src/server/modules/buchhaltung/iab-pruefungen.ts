import { betriebeAktiv } from "@haben/core";
import { eq, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db, Tx } from "../../db/index.ts";
import { schema } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { type Betrieb, listBetriebe } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import type { iabZuordnungSchema } from "./iab.ts";

// Prüfungen zum Investitionsabzugsbetrag (iab.ts): Betrieb eines IAB (#484), offenes Jahr und die Zuordnung zu einer Anlage im Bau (#3466)

export class IabError extends UserError {}

/** Die Betriebe der Firma (#484, § 7g Abs. 1 EStG je Betrieb); null, wenn sie nicht eingeschaltet sind: dann gilt alles gemeinsam wie bisher */
export type Betriebe = { liste: Betrieb[]; rueckfall: string | null } | null;

export async function ladeBetriebe(q: Db | Tx): Promise<Betriebe> {
  if (!betriebeAktiv(await loadCompany(q))) return null;
  const liste = await listBetriebe(q);
  return { liste, rueckfall: liste.find((b) => b.isFallback)?.id ?? null };
}

/** Betrieb einer Zeile oder KOST1: ohne Angabe der Rückfall-Betrieb, ohne eingeschaltete Betriebe immer null */
export const betriebVon = (betriebe: Betriebe, id: string | null): string | null => (betriebe ? (id ?? betriebe.rueckfall) : null);

export const imBetrieb = (betriebe: Betriebe, betrieb: string | null) => (row: { betriebId: string | null }) => betriebVon(betriebe, row.betriebId) === betrieb;

export function pruefeBetrieb(betriebe: Betriebe, id: string | null | undefined): string | null {
  if (!betriebe) {
    if (id) throw new IabError("Mehrere Betriebe sind für diese Firma nicht eingeschaltet.");
    return null;
  }
  const betrieb = id ?? betriebe.rueckfall;
  if (!betrieb || !betriebe.liste.some((b) => b.id === betrieb)) throw new IabError("Betrieb nicht gefunden.");
  return betrieb;
}

export async function iabOffenesJahr(tx: Tx, jahr: number): Promise<void> {
  // Dieselbe Sperre wie der Jahresabschluss, damit kein Abschluss dazwischenkommt.
  await tx.execute(sql`select haben_lock_audit_chain()`);
  const [abschluss] = await tx.select({ jahr: schema.yearClosings.year }).from(schema.yearClosings).where(eq(schema.yearClosings.year, jahr));
  if (abschluss) throw new IabError(`Das Jahr ${jahr} ist bereits abgeschlossen.`);
}

/** Ein IAB gehört zu seinem Betrieb (§ 7g Abs. 1 Satz 1 und Abs. 2 EStG): Die Anlage gehört über ihre KOST1 zu einem Betrieb, ohne KOST1 zum Rückfall-Betrieb */
export async function pruefeBetriebDerAnlage(
  tx: Tx,
  asset: { kost1Id: string | null },
  iab: { betriebId: string | null },
  anlageGehoert = "die Anlage gehört",
  hinweis = "",
): Promise<void> {
  const betriebe = await ladeBetriebe(tx);
  if (!betriebe) return;
  const [kost1] = asset.kost1Id
    ? await tx.select({ betriebId: schema.costCenters.betriebId }).from(schema.costCenters).where(eq(schema.costCenters.id, asset.kost1Id))
    : [];
  const betrieb = betriebVon(betriebe, kost1?.betriebId ?? null);
  if (betrieb !== betriebVon(betriebe, iab.betriebId)) {
    throw new IabError(
      `Ein IAB gehört zu seinem Betrieb (§ 7g Abs. 1 Satz 1 und Abs. 2 EStG); ${anlageGehoert} zu ${betriebe.liste.find((b) => b.id === betrieb)?.name}.${hinweis}`,
    );
  }
}

/** Ändert sich die KOST1 einer Anlage (vor der ersten AfA), muss sie zum Betrieb jedes ihrer zugeordneten IAB passen */
export async function pruefeBetriebDerZuordnungen(tx: Tx, assetId: string, kost1Id: string | null): Promise<void> {
  const iabs = await tx
    .select({ betriebId: schema.iabAbzuege.betriebId })
    .from(schema.iabZuordnungen)
    .innerJoin(schema.iabAbzuege, eq(schema.iabAbzuege.id, schema.iabZuordnungen.iabId))
    .where(eq(schema.iabZuordnungen.assetId, assetId));
  for (const iab of iabs) await pruefeBetriebDerAnlage(tx, { kost1Id }, iab, "mit dieser KOST1 gehörte die Anlage", " Nimm die Zuordnung zuerst zurück.");
}

/** Was sich an der Zuordnung zu einer Anlage im Bau schon prüfen lässt: Betrag, Herabsetzung und jeder IAB nur einmal */
export function iabImBauPruefen(data: z.infer<typeof iabZuordnungSchema>, offen: number, bisher: readonly { iabId: string }[]): void {
  if (bisher.some((row) => row.iabId === data.iabId)) throw new IabError("Ein IAB darf je Anlage nur einmal zugeordnet werden.");
  if (data.hinzurechnung > offen) throw new IabError("Die Hinzurechnung überschreitet den verfügbaren Betrag.");
  if (data.herabsetzung > data.hinzurechnung) throw new IabError("Die Herabsetzung darf höchstens der Hinzurechnung entsprechen.");
}
