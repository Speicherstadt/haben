import { projectBudgetFigures, type Cents, type ProjectBudgetFigures } from "@haben/core";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { contactRoleProblem } from "../stammdaten/index.ts";
import { projectStates } from "./budget.ts";

/*
 * Projekte eines Kunden mit Budget (netto, Cent) und Enddatum. Rechnungen ordnet der Rechnungseditor zu (budget.ts); hier
 * stehen Anlegen, Ändern, Archivieren und Löschen. Ein Projekt mit Rechnungen lässt sich nur archivieren.
 */

export class ProjectError extends UserError {}

export interface ProjectInput {
  name: string;
  /** Netto in Cent; null = ohne Budget */
  budgetCents: Cents | null;
  /** ISO-Datum; null = ohne Ende */
  endsOn: string | null;
}

export interface Project extends ProjectInput {
  id: string;
  contactId: string;
  archived: boolean;
}

/** Projekt mit dem Stand aus seinen Rechnungen, für den Kontakt und die Auswertung */
export interface ProjectWithBudget extends Project {
  customer: string;
  used: Cents;
  planned: Cents;
  /** Festgeschriebene Rechnungen (kind „rechnung“), ohne Storno und Korrektur */
  invoiceCount: number;
  figures: ProjectBudgetFigures;
}

const t = schema.projects;
const columns = {
  id: t.id,
  contactId: t.contactId,
  name: t.name,
  budgetCents: t.budgetCents,
  endsOn: t.endsOn,
  archived: sql<boolean>`${t.archivedAt} is not null`,
};

/** Projekte mit Stand, alphabetisch je Kunde; ohne `contactId` die aller Kunden */
export async function listProjects(heute: string, filter: { contactId?: string; archived?: boolean } = {}, q: Db | Tx = db): Promise<ProjectWithBudget[]> {
  const where = and(filter.contactId ? eq(t.contactId, filter.contactId) : undefined, filter.archived === false ? isNull(t.archivedAt) : undefined);
  const rows = await q
    .select({ ...columns, customer: schema.contacts.name })
    .from(t)
    .innerJoin(schema.contacts, eq(schema.contacts.id, t.contactId))
    .where(where)
    .orderBy(asc(schema.contacts.name), sql`lower(${t.name})`, asc(t.id));
  const states = await projectStates(
    q,
    rows.map((r) => r.id),
  );
  return rows.map((row) => {
    const state = states.get(row.id) ?? { used: 0, planned: 0, invoiceCount: 0 };
    return { ...row, ...state, figures: projectBudgetFigures({ budget: row.budgetCents, endsOn: row.endsOn, ...state }, heute) };
  });
}

function checkedInput(input: ProjectInput): ProjectInput {
  const name = input.name.trim();
  // Zeichen zählen wie length() in der Prüfung projects_name, nicht UTF-16-Einheiten
  if (!name || [...name].length > 120) throw new ProjectError("Der Name braucht 1 bis 120 Zeichen.", { felder: ["name"] });
  if (input.budgetCents !== null && (!Number.isSafeInteger(input.budgetCents) || input.budgetCents < 0)) {
    throw new ProjectError("Das Budget darf nicht negativ sein.", { felder: ["budget"] });
  }
  return { name, budgetCents: input.budgetCents, endsOn: input.endsOn };
}

function nameTaken(error: unknown): boolean {
  return typeof error === "object" && error !== null && JSON.stringify(error).includes("projects_contact_name_key");
}

const taken = (name: string) => new ProjectError(`Ein Projekt „${name}“ gibt es bei diesem Kunden schon.`, { felder: ["name"] });

/** Zwei gleichzeitige Anlagen oder Umbenennungen auf denselben Namen: der Index entscheidet */
function translateNameConflict(name: string) {
  return (error: unknown): never => {
    if (nameTaken(error)) throw taken(name);
    throw error;
  };
}

export async function createProject(actor: string, contactId: string, requested: ProjectInput): Promise<string> {
  const input = checkedInput(requested);
  return withActor(actor, async (tx) => {
    const problem = await contactRoleProblem(tx, contactId, "kunde");
    if (problem) throw new ProjectError(problem);
    const [created] = await tx
      .insert(t)
      .values({ ...input, contactId, createdBy: actor })
      .returning({ id: t.id });
    return created!.id;
  }).catch(translateNameConflict(input.name));
}

export async function updateProject(actor: string, id: string, requested: ProjectInput): Promise<void> {
  const input = checkedInput(requested);
  await withActor(actor, async (tx) => {
    const [current] = await tx.select(columns).from(t).where(eq(t.id, id)).for("update");
    if (!current) throw new ProjectError("Projekt nicht gefunden.");
    if (current.name === input.name && current.budgetCents === input.budgetCents && current.endsOn === input.endsOn) return;
    await tx
      .update(t)
      .set({ ...input, updatedAt: sql`now()` })
      .where(eq(t.id, id));
  }).catch(translateNameConflict(input.name));
}

/** Archivierte Projekte bleiben an ihren Rechnungen, lassen sich aber keiner weiteren zuordnen */
export async function setProjectArchived(actor: string, id: string, archived: boolean): Promise<void> {
  await withActor(actor, async (tx) => {
    const [updated] = await tx
      .update(t)
      .set({ archivedAt: archived ? sql`coalesce(${t.archivedAt}, now())` : null, updatedAt: sql`now()` })
      .where(eq(t.id, id))
      .returning({ id: t.id });
    if (!updated) throw new ProjectError("Projekt nicht gefunden.");
  });
}

/** Nur ohne Rechnungen, auch ohne Entwürfe; sonst archivieren */
export async function deleteProject(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    const [current] = await tx.select({ id: t.id }).from(t).where(eq(t.id, id)).for("update");
    if (!current) throw new ProjectError("Projekt nicht gefunden.");
    const [used] = await tx.select({ id: schema.invoiceProjects.id }).from(schema.invoiceProjects).where(eq(schema.invoiceProjects.projectId, id)).limit(1);
    if (used) throw new ProjectError("Dem Projekt sind Rechnungen zugeordnet. Archiviere es stattdessen.");
    await tx.delete(t).where(eq(t.id, id));
  });
}
