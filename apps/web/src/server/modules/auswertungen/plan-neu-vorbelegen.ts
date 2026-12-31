import type { PlanBearbeitungsStand, PlanDiff } from "@haben/core";
import { PlanError, type PlanEingabe } from "./plan-speicher.ts";

export interface PlanNeuVorbelegung {
  plan: PlanBearbeitungsStand;
  diff: PlanDiff;
  andereGewinnermittlung: boolean;
}

/** Rot-Stand der Server-Spezifikation (#1611, PR 6); die Implementierung folgt im Fix-Commit. */
export async function planNeuVorbelegung(_id: string, _jahr: number, _version: number): Promise<PlanNeuVorbelegung> {
  throw new PlanError("Noch nicht implementiert.");
}

export async function planNeuVorbelegungSpeichern(
  _actor: string,
  _id: string,
  _jahr: number,
  _version: number,
  _vorschau: PlanEingabe,
): Promise<{ version: number }> {
  throw new PlanError("Noch nicht implementiert.");
}
