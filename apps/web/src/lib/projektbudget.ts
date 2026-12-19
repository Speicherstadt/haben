import { formatEuro, type Cents, type ProjectBudgetFigures, type ProjectWarning } from "@haben/core";
import { formatDate } from "./format.ts";

// Texte zum Projektbudget für Rechnungseditor, Rückfrage beim Festschreiben, Kontakt und Auswertung

/** Ein Satz je Hinweis zu einer Rechnung an ein Projekt */
export function projektHinweisText(warning: ProjectWarning): string {
  switch (warning.kind) {
    case "budget":
      return warning.rest <= 0
        ? `Das Budget ist schon aufgebraucht (Rest ${formatEuro(warning.rest)}); diese Rechnung kommt mit ${formatEuro(warning.net)} netto dazu.`
        : `Diese Rechnung (${formatEuro(warning.net)} netto) übersteigt den Rest von ${formatEuro(warning.rest)} um ${formatEuro(warning.net - warning.rest)}.`;
    case "budgetWithDrafts":
      return `Zusammen mit den anderen offenen Entwürfen reicht das Budget nicht: Danach blieben ${formatEuro(warning.restAfterPlanned - warning.net)}.`;
    case "endDate":
      return `Die Leistung (${formatDate(warning.serviceDate)}) liegt nach dem Projektende am ${formatDate(warning.endsOn)}.`;
  }
}

/** Kurzer Stand eines Projekts: Rest vom Budget und Ende, etwa für den Hinweis am Feld */
export function projektStandText(project: { budgetCents: Cents | null; endsOn: string | null; used: Cents }): string {
  const teile: string[] = [];
  if (project.budgetCents !== null) teile.push(`Rest ${formatEuro(project.budgetCents - project.used)} von ${formatEuro(project.budgetCents)} netto`);
  if (project.endsOn) teile.push(`bis ${formatDate(project.endsOn)}`);
  return teile.length ? `${teile.join(", ")}.` : "Ohne Budget und Ende.";
}

/**
 * Status eines Projekts in Liste und Auswertung (Töne nach DESIGN.md, Status): Überschritten und Abgelaufen fehlt etwas,
 * „Knapp“ heißt, erst die offenen Entwürfe sprengen das Budget
 */
export function projektStatus(project: { archived: boolean; figures: ProjectBudgetFigures }): { tone: "neutral" | "ok" | "info" | "warn"; text: string } {
  if (project.archived) return { tone: "neutral", text: "Archiviert" };
  if (project.figures.overrun) return { tone: "warn", text: "Überschritten" };
  if (project.figures.expired) return { tone: "warn", text: "Abgelaufen" };
  if (project.figures.restAfterPlanned !== null && project.figures.restAfterPlanned < 0) return { tone: "info", text: "Knapp" };
  return { tone: "ok", text: "Im Rahmen" };
}
