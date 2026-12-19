import { inCents } from "@haben/core";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { authMiddleware, readMiddleware } from "../middleware.ts";
import { createProject, deleteProject, listProjects, projectChoices, setInvoiceProject, setProjectArchived, updateProject } from "../modules/projekte/index.ts";
import { today } from "../today.ts";

const projectInput = {
  name: z.string(),
  budgetCents: inCents(z.int().min(0)).nullable(),
  endsOn: z.iso.date().nullable(),
};

/** Projekte mit Stand; mit `contactId` die eines Kunden (Kontakt), sonst alle (Auswertungen › Projekte) */
export const getProjects = createServerFn({ method: "GET" })
  .middleware([readMiddleware])
  .validator(z.object({ contactId: z.uuid().optional(), archived: z.boolean().optional() }))
  .handler(({ data }) => listProjects(today(), data));

/** Projekte, die der Rechnungseditor für den Kunden anbietet, mit Stand ohne die Rechnung selbst */
export const getProjectChoices = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator(z.object({ contactId: z.uuid(), invoiceId: z.uuid().nullable() }))
  .handler(({ data }) => projectChoices(data.contactId, data.invoiceId));

export const createProjectFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ contactId: z.uuid(), ...projectInput }))
  .handler(async ({ data: { contactId, ...input }, context }) => ({ id: await createProject(context.user.id, contactId, input) }));

export const updateProjectFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), ...projectInput }))
  .handler(async ({ data: { id, ...input }, context }) => {
    await updateProject(context.user.id, id, input);
    return { ok: true };
  });

export const archiveProjectFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid(), archived: z.boolean() }))
  .handler(async ({ data, context }) => {
    await setProjectArchived(context.user.id, data.id, data.archived);
    return { ok: true };
  });

export const deleteProjectFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => {
    await deleteProject(context.user.id, data.id);
    return { ok: true };
  });

/** Projekt einer festgeschriebenen Rechnung ändern; im Entwurf speichert es der Editor mit */
export const setInvoiceProjectFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(z.object({ invoiceId: z.uuid(), projectId: z.uuid().nullable() }))
  .handler(async ({ data, context }) => {
    await setInvoiceProject(context.user.id, data.invoiceId, data.projectId);
    return { ok: true };
  });
