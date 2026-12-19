import { projectWarnings, type Cents, type ProjectWarning } from "@haben/core";
import { eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";

/*
 * Verbrauch der Projektbudgets aus den Rechnungen. Zugeordnet ist nur die Rechnung selbst (invoice_projects); ihre
 * Stornos und Korrekturen zählen über corrects_id mit, auch das Storno einer Korrektur (corrects_id → Korrektur →
 * Rechnung). Gezählt wird das Netto in Euro wie in Auswertungen › Kunden: festgeschrieben verbraucht, Entwürfe geplant.
 * Eine Schlussrechnung trägt nur den Rest nach ihren Abschlägen; Abschläge und Schlussrechnung zusammen ergeben die Leistung.
 */

export interface ProjectState {
  used: Cents;
  planned: Cents;
  invoiceCount: number;
}

/** Stand je Projekt; `ohne` ist ein Entwurf, der nicht als geplant zählt (der gerade geprüfte) */
export async function projectStates(q: Db | Tx, projectIds: string[], ohne?: string): Promise<Map<string, ProjectState>> {
  if (projectIds.length === 0) return new Map();
  const rows = await q.execute<{ project_id: string; used: string; planned: string; invoice_count: number }>(sql`
    with recursive kette(invoice_id, project_id) as (
      select ip.invoice_id, ip.project_id from ${schema.invoiceProjects} ip where ip.project_id in ${projectIds}
      union all
      select i.id, k.project_id from ${schema.invoices} i join kette k on i.corrects_id = k.invoice_id
    )
    select k.project_id,
      coalesce(sum(i.net) filter (where i.status = 'final'), 0)::text as used,
      coalesce(sum(i.net) filter (where i.status = 'draft' and i.id is distinct from ${ohne ?? null}::uuid), 0)::text as planned,
      (count(*) filter (where i.status = 'final' and i.kind = 'rechnung'))::int as invoice_count
    from kette k join ${schema.invoices} i on i.id = k.invoice_id
    group by k.project_id`);
  return new Map([...rows].map((r) => [r.project_id, { used: Number(r.used), planned: Number(r.planned), invoiceCount: Number(r.invoice_count) }]));
}

/** Projekt einer Rechnung, bei Storno und Korrektur das der Rechnung, die sie korrigieren; null = keins */
export async function projectOfInvoice(invoiceId: string, q: Db | Tx = db): Promise<{ id: string; name: string } | null> {
  const rows = await q.execute<{ id: string; name: string }>(sql`
    with recursive aufwaerts(id, corrects_id) as (
      select id, corrects_id from ${schema.invoices} where id = ${invoiceId}
      union all
      select i.id, i.corrects_id from ${schema.invoices} i join aufwaerts a on i.id = a.corrects_id
    )
    select p.id, p.name from aufwaerts a
      join ${schema.invoiceProjects} ip on ip.invoice_id = a.id
      join ${schema.projects} p on p.id = ip.project_id
    limit 1`);
  return [...rows][0] ?? null;
}

/** Projekte, die der Rechnungseditor anbietet, mit Stand ohne die Rechnung selbst; der Editor filtert nach dem Kunden */
export interface ProjectChoice {
  id: string;
  contactId: string;
  name: string;
  archived: boolean;
  budgetCents: Cents | null;
  endsOn: string | null;
  used: Cents;
  /** Andere offene Entwürfe */
  planned: Cents;
}

/** Nicht archivierte Projekte aller Kunden und das schon gewählte, auch wenn es inzwischen archiviert ist */
export async function projectChoices(invoiceId: string | null, q: Db | Tx = db): Promise<ProjectChoice[]> {
  const p = schema.projects;
  const own = invoiceId ? await assignedProjectId(q, invoiceId) : null;
  const rows = await q
    .select({
      id: p.id,
      contactId: p.contactId,
      name: p.name,
      archived: sql<boolean>`${p.archivedAt} is not null`,
      budgetCents: p.budgetCents,
      endsOn: p.endsOn,
    })
    .from(p)
    .where(sql`${p.archivedAt} is null or ${p.id} = ${own}::uuid`)
    .orderBy(sql`lower(${p.name})`, p.id);
  const states = await projectStates(
    q,
    rows.map((r) => r.id),
    invoiceId ?? undefined,
  );
  return rows.map((r) => ({ ...r, used: states.get(r.id)?.used ?? 0, planned: states.get(r.id)?.planned ?? 0 }));
}

/** Projekt einer Rechnung für ihre Kopie oder ihren Ersatz: nur, solange es nicht archiviert ist */
export async function activeProjectOf(invoiceId: string, q: Db | Tx = db): Promise<string | null> {
  const [row] = await q
    .select({ id: schema.projects.id })
    .from(schema.invoiceProjects)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.invoiceProjects.projectId))
    .where(sql`${schema.invoiceProjects.invoiceId} = ${invoiceId} and ${schema.projects.archivedAt} is null`);
  return row?.id ?? null;
}

async function assignedProjectId(q: Db | Tx, invoiceId: string): Promise<string | null> {
  const [row] = await q
    .select({ projectId: schema.invoiceProjects.projectId })
    .from(schema.invoiceProjects)
    .where(eq(schema.invoiceProjects.invoiceId, invoiceId));
  return row?.projectId ?? null;
}

/**
 * Projekt einer Rechnung setzen (`projectId`) oder entfernen (null). Nur Rechnungen, kein Storno und keine Korrektur;
 * das Projekt gehört zum Kunden der Rechnung. Ein archiviertes Projekt bleibt, wo es ist, wird aber nicht neu gewählt.
 * Der Aufrufer sperrt die Rechnung.
 */
export async function assignProject(
  tx: Tx,
  invoice: { id: string; kind: string; contactId: string | null },
  projectId: string | null,
  makeError: (message: string) => Error = (message) => new UserError(message),
): Promise<void> {
  const current = await assignedProjectId(tx, invoice.id);
  if (current === projectId) return;
  if (projectId === null) {
    await tx.delete(schema.invoiceProjects).where(eq(schema.invoiceProjects.invoiceId, invoice.id));
    return;
  }
  if (invoice.kind !== "rechnung") throw makeError("Storno und Korrektur zählen zum Projekt der Rechnung, die sie korrigieren.");
  const [project] = await tx
    .select({ contactId: schema.projects.contactId, archivedAt: schema.projects.archivedAt })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId))
    .for("share");
  if (!project) throw makeError("Projekt nicht gefunden.");
  if (project.contactId !== invoice.contactId) throw makeError("Das Projekt gehört zu einem anderen Kunden.");
  if (project.archivedAt) throw makeError("Das Projekt ist archiviert. Hol es zurück, um ihm Rechnungen zuzuordnen.");
  await tx
    .insert(schema.invoiceProjects)
    .values({ invoiceId: invoice.id, projectId })
    .onConflictDoUpdate({ target: schema.invoiceProjects.invoiceId, set: { projectId } });
}

/** Projekt einer Rechnung außerhalb des Editors ändern, auch festgeschrieben: Die Zuordnung ist nicht Teil des Siegels */
export async function setInvoiceProject(actor: string, invoiceId: string, projectId: string | null): Promise<void> {
  await withActor(actor, async (tx) => {
    const [invoice] = await tx
      .select({ id: schema.invoices.id, kind: schema.invoices.kind, contactId: schema.invoices.contactId })
      .from(schema.invoices)
      .where(eq(schema.invoices.id, invoiceId))
      .for("share");
    if (!invoice) throw new UserError("Rechnung nicht gefunden.");
    await assignProject(tx, invoice, projectId);
  });
}

/**
 * Beim Speichern eines Entwurfs ohne Angabe zum Projekt (REST-API): Es bleibt, solange es zum Kunden passt; nach einem
 * Wechsel des Kunden fällt es weg.
 */
export async function dropProjectOfOtherCustomer(tx: Tx, invoice: { id: string; contactId: string | null }): Promise<void> {
  await tx.execute(sql`
    delete from ${schema.invoiceProjects} ip using ${schema.projects} p
    where ip.invoice_id = ${invoice.id} and p.id = ip.project_id and p.contact_id is distinct from ${invoice.contactId}::uuid`);
}

/** Hinweise zur Rechnung beim Festschreiben; null ohne Projekt */
export async function projectCheck(
  q: Db | Tx,
  invoice: { id: string; kind: string; net: Cents; serviceDate: string },
): Promise<{ projectId: string; name: string; warnings: ProjectWarning[] } | null> {
  if (invoice.kind !== "rechnung") return null;
  const [project] = await q
    .select({ id: schema.projects.id, name: schema.projects.name, budgetCents: schema.projects.budgetCents, endsOn: schema.projects.endsOn })
    .from(schema.invoiceProjects)
    .innerJoin(schema.projects, eq(schema.projects.id, schema.invoiceProjects.projectId))
    .where(eq(schema.invoiceProjects.invoiceId, invoice.id));
  if (!project) return null;
  const state = (await projectStates(q, [project.id], invoice.id)).get(project.id) ?? { used: 0, planned: 0 };
  const warnings = projectWarnings({ budget: project.budgetCents, endsOn: project.endsOn, used: state.used, planned: state.planned }, invoice);
  return { projectId: project.id, name: project.name, warnings };
}
