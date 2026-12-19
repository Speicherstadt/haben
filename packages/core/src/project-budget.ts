import type { BasisPoints, Cents } from "./money.ts";
import { roundHalfAwayFromZero } from "./money.ts";

/*
 * Projektbudgets: Ein Projekt eines Kunden hat ein Budget netto in Euro und ein Enddatum, beides optional. Festgeschriebene
 * Rechnungen verbrauchen das Budget, Stornos und Korrekturen geben es zurück oder verbrauchen mehr (ihr Netto ist negativ
 * bzw. die Differenz); offene Entwürfe sind geplant. Rechnet nur, bucht nichts.
 */

/** Stand eines Projekts aus seinen Rechnungen, Netto in Euro */
export interface ProjectBudgetState {
  /** null = ohne Budget */
  budget: Cents | null;
  /** Letzter Tag des Projekts, ISO; null = ohne Ende */
  endsOn: string | null;
  /** Festgeschriebene Rechnungen samt Stornos und Korrekturen */
  used: Cents;
  /** Offene Entwürfe */
  planned: Cents;
}

export interface ProjectBudgetFigures {
  /** Budget minus Verbrauch; null ohne Budget */
  rest: Cents | null;
  /** Rest nach den offenen Entwürfen; null ohne Budget */
  restAfterPlanned: Cents | null;
  /** Verbrauch in Basispunkten des Budgets; null ohne Budget oder bei Budget 0 */
  usedBp: BasisPoints | null;
  /** Überschritten heißt: Rest unter 0. Abgelaufen: das Enddatum liegt vor heute */
  overrun: boolean;
  expired: boolean;
}

export function projectBudgetFigures(state: ProjectBudgetState, today: string): ProjectBudgetFigures {
  const rest = state.budget === null ? null : state.budget - state.used;
  return {
    rest,
    restAfterPlanned: rest === null ? null : rest - state.planned,
    usedBp: state.budget ? roundHalfAwayFromZero((state.used * 10_000) / state.budget) : null,
    overrun: rest !== null && rest < 0,
    expired: state.endsOn !== null && state.endsOn < today,
  };
}

/**
 * Hinweis zu einer Rechnung an ein Projekt:
 * - `budget`: Mit der Rechnung liegt der Verbrauch über dem Budget.
 * - `budgetWithDrafts`: Erst zusammen mit den anderen offenen Entwürfen; nur ein Hinweis im Editor, keine Rückfrage.
 * - `endDate`: Die Leistung liegt nach dem Ende des Projekts.
 */
export type ProjectWarning =
  | { kind: "budget"; rest: Cents; net: Cents }
  | { kind: "budgetWithDrafts"; restAfterPlanned: Cents; net: Cents }
  | { kind: "endDate"; endsOn: string; serviceDate: string };

/**
 * Hinweise zu einer Rechnung mit `net` und Leistungstag `serviceDate`. `state.planned` sind die anderen offenen
 * Entwürfe, ohne diese Rechnung. Eine Rechnung ohne positives Netto verbraucht nichts und bekommt keinen Budgethinweis.
 */
export function projectWarnings(state: ProjectBudgetState, invoice: { net: Cents; serviceDate: string }): ProjectWarning[] {
  const warnings: ProjectWarning[] = [];
  if (state.budget !== null && invoice.net > 0) {
    const rest = state.budget - state.used;
    const restAfterPlanned = rest - state.planned;
    if (invoice.net > rest) warnings.push({ kind: "budget", rest, net: invoice.net });
    else if (invoice.net > restAfterPlanned) warnings.push({ kind: "budgetWithDrafts", restAfterPlanned, net: invoice.net });
  }
  if (state.endsOn !== null && invoice.serviceDate > state.endsOn) warnings.push({ kind: "endDate", endsOn: state.endsOn, serviceDate: invoice.serviceDate });
  return warnings;
}

/** Hinweise, die beim Festschreiben eine Rückfrage brauchen */
export function confirmableProjectWarnings(warnings: ProjectWarning[]): ProjectWarning[] {
  return warnings.filter((w) => w.kind !== "budgetWithDrafts");
}

/**
 * Schlüssel einer Rückfrage: Bestätigt gilt nur der Stand, den die Person gesehen hat. Ändern sich Rest, Netto oder
 * Daten bis zum Festschreiben, fragt Haben neu.
 */
export function projectConfirmationKey(projectId: string, warnings: ProjectWarning[]): string {
  const parts = confirmableProjectWarnings(warnings).map((w) =>
    w.kind === "budget" ? `budget:${w.rest}:${w.net}` : w.kind === "endDate" ? `ende:${w.endsOn}:${w.serviceDate}` : "",
  );
  return [projectId, ...parts].join("|");
}
