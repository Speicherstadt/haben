import { inCents, TIME_ORDER_MESSAGE } from "@haben/core";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";

/**
 * Abrechenbare Leistungen (#417): Zeiteinträge je Kunde. Die Dauer steht in Minuten (höchstens ein Tag), der
 * Stundensatz in Cent als Kopie vom Anlegen: Er kommt vom Kunden, ein eigener Satz am Eintrag geht vor, und eine
 * spätere Änderung am Kunden berührt bestehende Einträge nicht. Von außen (Kimai, Toggl) angelegte Einträge tragen
 * Quelle und Kennung; derselbe Aufruf zweimal ergibt einen Eintrag.
 */

export class ServiceEntryError extends UserError {}

export const isRealDate = (v: string) => {
  const d = new Date(`${v}T00:00:00Z`);
  // Jahre vor 1900 sind kein Arbeitstag; Postgres lehnt 0000 ab
  // Kein Buchungsjahr: Prüfung eines gültigen Datums
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && d.getUTCFullYear() >= 1900;
};

const clockMinute = z.number().int("Uhrzeit in ganzen Minuten").min(0, "Uhrzeit ungültig").max(1439, "Uhrzeit spätestens 23:59").nullable().optional();

export const serviceEntrySchema = z.object({
  contactId: z.string().uuid("Kunde fehlt"),
  workedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Datum hat die Form JJJJ-MM-TT")
    .refine(isRealDate, "Datum ungültig"),
  minutes: z
    .number()
    .int("Dauer in ganzen Minuten")
    .min(1, "Dauer fehlt")
    .max(24 * 60, "Dauer höchstens 24 Stunden")
    .optional(),
  /** Von und Bis in Minuten seit Mitternacht; dann ergibt sich die Dauer. null = ohne Uhrzeit, fehlt = siehe timeValues */
  startMinute: clockMinute,
  endMinute: clockMinute,
  description: z.string().trim().max(2000).default(""),
  /** Stundensatz in Cent; fehlt = der Satz des Kunden (beim Anlegen) bzw. unverändert (beim Ändern) */
  hourlyRateCents: inCents(z.number().int("Stundensatz in ganzen Cent").min(0, "Stundensatz nicht negativ").max(100_000_00, "Stundensatz zu hoch")).optional(),
  /** Erfasst, aber nie in einem Rechnungsentwurf; fehlt = nein (beim Anlegen) bzw. unverändert (beim Ändern) */
  nonBillable: z.boolean().optional(),
  /** Abrechenbare Dauer in Minuten; null = die erfasste, fehlt = unverändert */
  billableMinutes: z
    .number()
    .int("Abrechenbare Dauer in ganzen Minuten")
    .min(1, "Abrechenbare Dauer fehlt")
    .max(24 * 60, "Abrechenbare Dauer höchstens 24 Stunden")
    .nullable()
    .optional(),
  /** Projekt als freier Text; keine Projektverwaltung */
  project: z.string().trim().max(200, "Projekt höchstens 200 Zeichen").optional(),
});

export type ServiceEntryInput = z.input<typeof serviceEntrySchema>;

interface TimeInput {
  minutes?: number | undefined;
  startMinute?: number | null | undefined;
  endMinute?: number | null | undefined;
}

/** Was an Dauer und Uhrzeiten nicht zusammenpasst, mit dem Feld dazu; null, wenn alles passt. Auch für die REST-API */
export function timeProblem({ minutes, startMinute, endMinute }: TimeInput): { field: "minutes" | "start" | "end"; message: string } | null {
  if (typeof startMinute !== typeof endMinute || (startMinute === null) !== (endMinute === null)) {
    return { field: startMinute == null ? "start" : "end", message: "Von und Bis gehören zusammen" };
  }
  if (startMinute == null || endMinute == null) return minutes === undefined ? { field: "minutes", message: "Dauer fehlt" } : null;
  if (endMinute <= startMinute) return { field: "end", message: TIME_ORDER_MESSAGE };
  if (minutes !== undefined && minutes !== endMinute - startMinute) return { field: "minutes", message: "Die Dauer passt nicht zu Von und Bis" };
  return null;
}

/** Eingabe des Moduls: wie das Schema, Dauer und Uhrzeiten geprüft, die Dauer ausgerechnet */
function withDuration<T extends z.output<typeof serviceEntrySchema>>(data: T): T & { minutes: number } {
  const problem = timeProblem(data);
  if (problem) throw new ServiceEntryError(problem.message);
  const { startMinute, endMinute } = data;
  return { ...data, minutes: startMinute != null && endMinute != null ? endMinute - startMinute : data.minutes! };
}

/**
 * Uhrzeiten beim Ändern eines vorhandenen Eintrags: Ein Aufruf ohne sie (ein Zeiterfassungsprogramm oder Umzug, der nur
 * die Dauer kennt) behält sie bei gleicher Dauer; bei anderer passten sie nicht mehr und fallen weg.
 */
function timeValues({ minutes, startMinute, endMinute }: TimeInput & { minutes: number }) {
  const e = schema.serviceEntries;
  if (startMinute !== undefined) return { startMinute, endMinute: endMinute ?? null };
  return {
    startMinute: sql<number | null>`case when ${e.minutes} = ${minutes} then ${e.startMinute} end`,
    endMinute: sql<number | null>`case when ${e.minutes} = ${minutes} then ${e.endMinute} end`,
  };
}

const externalSchema = serviceEntrySchema.extend({
  source: z.string().trim().min(1, "Quelle fehlt").max(40),
  externalId: z.string().trim().min(1, "Kennung fehlt").max(200),
});

export type ExternalServiceEntryInput = z.input<typeof externalSchema>;

export interface ServiceEntry {
  id: string;
  contactId: string;
  workedOn: string;
  minutes: number;
  startMinute: number | null;
  endMinute: number | null;
  description: string;
  hourlyRateCents: number | null;
  nonBillable: boolean;
  billableMinutes: number | null;
  project: string;
  source: string | null;
  externalId: string | null;
  /** Rechnung, auf der der Eintrag steht (Entwurf oder festgeschrieben); null = offen, auch nach dem Storno der Rechnung */
  invoiceId: string | null;
  invoiceNumber: string | null;
  invoiceStatus: "draft" | "final" | null;
}

/** Rechnungen, die durch eine festgeschriebene Stornorechnung aufgehoben sind (wie bei der Abrechnung von Angeboten) */
const cancelledInvoices = sql`select corrects_id from invoices where kind = 'storno' and status = 'final' and corrects_id is not null`;

/** Der Eintrag steht auf einer Rechnung, die gilt: Entwurf oder festgeschrieben und nicht storniert */
export const onActiveInvoice = sql<boolean>`(${schema.serviceEntries.invoiceId} is not null and ${schema.serviceEntries.invoiceId} not in (${cancelledInvoices}))`;

const columns = {
  id: schema.serviceEntries.id,
  contactId: schema.serviceEntries.contactId,
  workedOn: schema.serviceEntries.workedOn,
  minutes: schema.serviceEntries.minutes,
  startMinute: schema.serviceEntries.startMinute,
  endMinute: schema.serviceEntries.endMinute,
  description: schema.serviceEntries.description,
  hourlyRateCents: schema.serviceEntries.hourlyRateCents,
  nonBillable: schema.serviceEntries.nonBillable,
  billableMinutes: schema.serviceEntries.billableMinutes,
  project: schema.serviceEntries.project,
  source: schema.serviceEntries.externalSource,
  externalId: schema.serviceEntries.externalId,
  invoiceId: sql<string | null>`case when ${onActiveInvoice} then ${schema.serviceEntries.invoiceId} end`,
  invoiceNumber: sql<string | null>`case when ${onActiveInvoice} then ${schema.invoices.number} end`,
  invoiceStatus: sql<"draft" | "final" | null>`case when ${onActiveInvoice} then ${schema.invoices.status} end`,
};

const withInvoice = eq(schema.invoices.id, schema.serviceEntries.invoiceId);

export interface ServiceEntryFilter {
  contactId?: string;
  /** Arbeitstage von bis einschließlich, JJJJ-MM-TT */
  from?: string;
  to?: string;
  /** offen = abrechenbar und auf keiner Rechnung; abgerechnet = auf einer Rechnung (Entwurf oder festgeschrieben); nicht abrechenbar */
  status?: "offen" | "abgerechnet" | "nicht-abrechenbar";
  /** Teil des Projekts oder der Tätigkeit, ohne Rücksicht auf Groß- und Kleinschreibung (#1933) */
  project?: string;
  description?: string;
}

/** Suchmuster „enthält“ für ilike; %, _ und \ aus der Eingabe zählen als Zeichen */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

/** Einträge, die neuesten Arbeitstage zuerst */
export async function listServiceEntries(filter: ServiceEntryFilter = {}): Promise<ServiceEntry[]> {
  return db
    .select(columns)
    .from(schema.serviceEntries)
    .leftJoin(schema.invoices, withInvoice)
    .where(
      and(
        filter.status === "offen" ? and(eq(schema.serviceEntries.nonBillable, false), sql`not ${onActiveInvoice}`) : undefined,
        filter.status === "abgerechnet" ? onActiveInvoice : undefined,
        filter.status === "nicht-abrechenbar" ? eq(schema.serviceEntries.nonBillable, true) : undefined,
        filter.contactId ? eq(schema.serviceEntries.contactId, filter.contactId) : undefined,
        filter.from ? gte(schema.serviceEntries.workedOn, filter.from) : undefined,
        filter.to ? lte(schema.serviceEntries.workedOn, filter.to) : undefined,
        filter.project ? ilike(schema.serviceEntries.project, containing(filter.project)) : undefined,
        filter.description ? ilike(schema.serviceEntries.description, containing(filter.description)) : undefined,
      ),
    )
    .orderBy(desc(schema.serviceEntries.workedOn), sql`${schema.serviceEntries.startMinute} desc nulls last`, desc(schema.serviceEntries.createdAt));
}

/** Für die Kontaktseite (#1557): Zahl aller Einträge des Kunden und die offene, abrechenbare Zeit (wie billableMinutes in @haben/core) */
export async function serviceSummaryOfContact(contactId: string): Promise<{ entries: number; openMinutes: number }> {
  const e = schema.serviceEntries;
  const [row] = await db
    .select({
      entries: sql<number>`count(*)::int`,
      openMinutes: sql<number>`coalesce(sum(coalesce(${e.billableMinutes}, ${e.minutes})) filter (where not ${e.nonBillable} and not ${onActiveInvoice}), 0)::int`,
    })
    .from(e)
    .where(eq(e.contactId, contactId));
  return row ?? { entries: 0, openMinutes: 0 };
}

export interface EntryCustomer {
  eintraege: number;
  id: string;
  name: string;
  hourlyRateCents: number | null;
  /** Archiviert oder kein Kunde mehr, aber mit Einträgen: steht in der Liste und im Filter, wird für neue Einträge nicht angeboten */
  inactive: boolean;
}

/** Die Kunden der Seite: alle aktiven und die archivierten oder nicht mehr als Kunde geführten, bei denen noch Einträge liegen; nach Name */
export async function listEntryCustomers(): Promise<EntryCustomer[]> {
  const c = schema.contacts;
  const eintraege = count(schema.serviceEntries.id);
  const rows = await db
    .select({ eintraege, id: c.id, name: c.name, hourlyRateCents: c.hourlyRateCents, archivedAt: c.archivedAt, isCustomer: c.isCustomer })
    .from(c)
    .leftJoin(schema.serviceEntries, eq(schema.serviceEntries.contactId, c.id))
    .groupBy(c.id)
    .having(or(and(eq(c.isCustomer, true), isNull(c.archivedAt)), sql`${eintraege} > 0`))
    .orderBy(asc(c.name));
  return rows.map(({ archivedAt, isCustomer, ...rest }) => ({ ...rest, inactive: archivedAt !== null || !isCustomer }));
}

/** Ein Eintrag; null, wenn es ihn nicht gibt */
export async function getServiceEntry(id: string): Promise<ServiceEntry | null> {
  const [row] = await db.select(columns).from(schema.serviceEntries).leftJoin(schema.invoices, withInvoice).where(eq(schema.serviceEntries.id, id));
  return row ?? null;
}

/** Sperrt den Eintrag und lehnt ab, wenn er auf einer Rechnung steht, die gilt: erst den Entwurf löschen bzw. die Rechnung stornieren */
async function lockOpenEntry(tx: Tx, id: string): Promise<{ id: string; contactId: string }> {
  const [entry] = await tx
    .select({
      id: schema.serviceEntries.id,
      contactId: schema.serviceEntries.contactId,
      number: schema.invoices.number,
      status: schema.invoices.status,
      billed: onActiveInvoice,
    })
    .from(schema.serviceEntries)
    .leftJoin(schema.invoices, withInvoice)
    .where(eq(schema.serviceEntries.id, id))
    .for("update", { of: schema.serviceEntries });
  if (!entry) throw new ServiceEntryError("Eintrag nicht gefunden.");
  if (entry.billed) {
    throw new ServiceEntryError(
      entry.status === "draft"
        ? "Der Eintrag steht auf einem Rechnungsentwurf. Lösche den Entwurf, dann lässt er sich wieder ändern."
        : `Der Eintrag ist mit der Rechnung ${entry.number} abgerechnet. Erst ein Storno der Rechnung macht ihn wieder änderbar.`,
    );
  }
  return entry;
}

/** Der Stundensatz des Kunden; wirft, wenn es den Kunden nicht gibt, er keiner (nur Lieferant) oder archiviert ist */
async function contactRate(tx: Tx, contactId: string): Promise<number | null> {
  const [contact] = await tx
    .select({ rate: schema.contacts.hourlyRateCents, isCustomer: schema.contacts.isCustomer, archivedAt: schema.contacts.archivedAt })
    .from(schema.contacts)
    .where(eq(schema.contacts.id, contactId));
  if (!contact) throw new ServiceEntryError("Kunde nicht gefunden.");
  if (!contact.isCustomer) throw new ServiceEntryError("Der Kontakt ist kein Kunde.");
  if (contact.archivedAt !== null) throw new ServiceEntryError("Der Kunde ist archiviert.");
  return contact.rate;
}

/** Werte der neuen Felder beim Anlegen: ohne Angabe nicht „nicht abrechenbar“, ohne abrechenbare Dauer, ohne Projekt */
const vorgaben = (data: { nonBillable?: boolean; billableMinutes?: number | null; project?: string }) => ({
  nonBillable: data.nonBillable ?? false,
  billableMinutes: data.billableMinutes ?? null,
  project: data.project ?? "",
});

export async function createServiceEntry(actor: string, input: ServiceEntryInput): Promise<string> {
  const data = withDuration(serviceEntrySchema.parse(input));
  return withActor(actor, async (tx) => {
    const contactDefault = await contactRate(tx, data.contactId);
    const rate = data.hourlyRateCents ?? contactDefault;
    const [created] = await tx
      .insert(schema.serviceEntries)
      .values({ ...data, ...vorgaben(data), hourlyRateCents: rate, createdBy: actor })
      .returning({ id: schema.serviceEntries.id });
    return created!.id;
  });
}

export async function updateServiceEntry(actor: string, id: string, input: ServiceEntryInput): Promise<void> {
  const data = withDuration(serviceEntrySchema.parse(input));
  await withActor(actor, async (tx) => {
    const entry = await lockOpenEntry(tx, id);
    // Ein Eintrag bleibt änderbar, auch wenn der Kunde inzwischen archiviert ist; ein anderer Kunde muss passen
    if (entry.contactId !== data.contactId) await contactRate(tx, data.contactId);
    await tx
      .update(schema.serviceEntries)
      .set({ ...data, ...timeValues(data), hourlyRateCents: data.hourlyRateCents, updatedAt: sql`now()` })
      .where(eq(schema.serviceEntries.id, id));
  });
}

export async function deleteServiceEntry(actor: string, id: string): Promise<void> {
  await withActor(actor, async (tx) => {
    await lockOpenEntry(tx, id);
    await tx.delete(schema.serviceEntries).where(eq(schema.serviceEntries.id, id));
  });
}

/**
 * Legt einen Eintrag mit Quelle und Kennung an oder aktualisiert den vorhandenen mit derselben Kennung (ein Zeiterfassungs-
 * programm schickt dieselbe Zeile bei jedem Abruf). Ein vorhandener Satz bleibt, wenn der Aufruf keinen mitbringt.
 */
export async function upsertExternalServiceEntry(actor: string, input: ExternalServiceEntryInput): Promise<{ id: string; created: boolean }> {
  const { source, externalId, ...rest } = withDuration(externalSchema.parse(input));
  return withActor(actor, async (tx) => {
    // Ein schon abgerechneter Eintrag bleibt, wie er ist: ein erneuter Abruf aus dem Zeiterfassungsprogramm ändert ihn nicht, meldet aber keinen Fehler
    const [existing] = await tx
      .select({ id: schema.serviceEntries.id, billed: onActiveInvoice })
      .from(schema.serviceEntries)
      .where(and(eq(schema.serviceEntries.externalSource, source), eq(schema.serviceEntries.externalId, externalId)))
      .for("update");
    if (existing?.billed) return { id: existing.id, created: false };
    const contactDefault = await contactRate(tx, rest.contactId);
    const rate = rest.hourlyRateCents ?? contactDefault;
    const [row] = await tx
      .insert(schema.serviceEntries)
      .values({ ...rest, ...vorgaben(rest), hourlyRateCents: rate, externalSource: source, externalId, createdBy: actor })
      .onConflictDoUpdate({
        target: [schema.serviceEntries.externalSource, schema.serviceEntries.externalId],
        set: {
          contactId: rest.contactId,
          workedOn: rest.workedOn,
          minutes: rest.minutes,
          ...timeValues(rest),
          description: rest.description,
          ...(rest.hourlyRateCents === undefined ? {} : { hourlyRateCents: rest.hourlyRateCents }),
          ...(rest.nonBillable === undefined ? {} : { nonBillable: rest.nonBillable }),
          ...(rest.billableMinutes === undefined ? {} : { billableMinutes: rest.billableMinutes }),
          ...(rest.project === undefined ? {} : { project: rest.project }),
          updatedAt: sql`now()`,
        },
      })
      .returning({ id: schema.serviceEntries.id, created: sql<boolean>`(xmax = 0)` });
    return { id: row!.id, created: row!.created };
  });
}

/** Kennungen einer Quelle, deren Eintrag in Haben auf einer gültigen Rechnung steht; ein erneuter Abruf ändert sie nicht */
export async function billedExternalIds(source: string, externalIds: readonly string[]): Promise<Set<string>> {
  if (externalIds.length === 0) return new Set();
  const rows = await db
    .select({ id: schema.serviceEntries.externalId })
    .from(schema.serviceEntries)
    .where(and(eq(schema.serviceEntries.externalSource, source), inArray(schema.serviceEntries.externalId, [...externalIds]), onActiveInvoice));
  return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
}
