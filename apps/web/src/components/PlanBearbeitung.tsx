import type { BasisPoints, Cents, PlanKostenart } from "@haben/core";

export interface PlanBearbeitungsAktionen {
  version: number;
  regler: BasisPoints;
  reglerJeKostenart: Partial<Record<PlanKostenart, BasisPoints>>;
  onMonat: (kostenart: PlanKostenart, monat: string, betrag: Cents | null) => void;
  onRegler: (kostenart: PlanKostenart, regler: BasisPoints) => void;
}

/** Rot-Stand der UI-Spezifikation (#1611, PR 6); die Implementierung folgt im Fix-Commit. */
export function monatsEingabe(_text: string): { betrag: Cents | null; fehler: string | null } {
  return { betrag: 0, fehler: null };
}

/** Rot-Stand der UI-Spezifikation (#1611, PR 6); die Implementierung folgt im Fix-Commit. */
export function PlanBearbeitung(_props: unknown): null {
  return null;
}
