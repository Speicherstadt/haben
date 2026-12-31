import type { BasisPoints, Cents, PlanKostenart } from "@haben/core";
import { PlanError } from "./plan-speicher.ts";

/** Rot-Stand der Server-Spezifikation (#1611, PR 6); die Implementierung folgt im Fix-Commit. */
export async function planMonatAendern(
  _actor: string,
  _id: string,
  _jahr: number,
  _version: number,
  _kostenart: PlanKostenart,
  _monat: string,
  _betrag: Cents | null,
): Promise<{ version: number }> {
  throw new PlanError("Noch nicht implementiert.");
}

export async function planReglerAendern(
  _actor: string,
  _id: string,
  _jahr: number,
  _version: number,
  _kostenart: PlanKostenart,
  _regler: BasisPoints,
): Promise<{ version: number }> {
  throw new PlanError("Noch nicht implementiert.");
}
