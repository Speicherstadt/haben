import { billableAmount } from "@haben/core";
import type { ImportedTime, ImportedTimeResult } from "@haben/import";
import { inArray } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { billedExternalIds, upsertExternalServiceEntry } from "../leistungen/index.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";

/*
 * Offene Zeiten aus einem Umzug (FastBill, MOCO) als Zeiteinträge: Kunde über seine Kennung im alten Programm, Vorschau
 * je Kunde, Anlegen über upsertExternalServiceEntry (Quelle und Kennung der Zeit). Ein zweiter Lauf aktualisiert offene
 * Einträge statt sie zu verdoppeln; in Haben schon abgerechnete bleiben, wie sie sind, und zählen nicht als offen.
 */

export interface TimesPlan {
  /** Im alten Programm abgerechnete Zeiten, nicht übernommen; null = nicht abgerufen */
  billed: number | null;
  /** Zeiten aus archivierten Projekten, bewusst nicht übernommen und nicht einzeln aufgeführt */
  archived: number;
  /** Schon übernommen und in Haben abgerechnet; ein erneuter Abruf ändert sie nicht */
  billedInHaben: number;
  customers: { name: string; entries: number; minutes: number; amountCents: number }[];
  problems: { timeId: string; customer: string; reason: string }[];
  ready: number;
}

interface Customer {
  id: string;
  name: string;
  rate: number | null;
  /** Warum keine Zeiten an ihn gehen; null = es geht */
  usable: string | null;
}

export interface SortedTimes {
  billedInHaben: number;
  ok: ImportedTime[];
  problems: TimesPlan["problems"];
  customers: Map<string, Customer>;
}

type IdColumn = typeof schema.contacts.fastbillId | typeof schema.contacts.mocoId;

async function customersByImportId(column: IdColumn, ids: string[]): Promise<Map<string, Customer>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      id: schema.contacts.id,
      importId: column,
      name: schema.contacts.name,
      rate: schema.contacts.hourlyRateCents,
      isCustomer: schema.contacts.isCustomer,
      archivedAt: schema.contacts.archivedAt,
    })
    .from(schema.contacts)
    .where(inArray(column, ids));
  return new Map(
    rows.map((r) => [
      r.importId!,
      { id: r.id, name: r.name, rate: r.rate, usable: r.archivedAt ? "Der Kunde ist archiviert." : r.isCustomer ? null : "Der Kontakt ist kein Kunde." },
    ]),
  );
}

/** Trennt übernehmbare Zeiten von denen mit Fehlern; was in Haben schon abgerechnet ist, fällt heraus */
export async function sortTimes(source: string, column: IdColumn, mapped: ImportedTimeResult[]): Promise<SortedTimes> {
  const customers = await customersByImportId(column, [...new Set(mapped.flatMap((m) => (m.ok ? m.time.customerId : m.customerId) ?? []))]);
  const inHaben = await billedExternalIds(
    source,
    mapped.flatMap((m) => (m.ok ? [m.time.timeId] : [])),
  );
  const ok: ImportedTime[] = [];
  const problems: TimesPlan["problems"] = [];
  for (const m of mapped.filter((x) => !(x.ok && inHaben.has(x.time.timeId)))) {
    const id = m.ok ? m.time.customerId : m.customerId;
    const customer = id ? customers.get(id) : undefined;
    const label = customer?.name ?? (id ? `Kunde ${id}` : "ohne Kunde");
    if (!m.ok) problems.push({ timeId: m.timeId, customer: label, reason: m.reason });
    else if (!id) problems.push({ timeId: m.time.timeId, customer: label, reason: "Die Zeit nennt keinen Kunden, auch nicht über ihr Projekt." });
    else if (!customer) problems.push({ timeId: m.time.timeId, customer: label, reason: "Der Kunde ist in Haben nicht da. Zuerst „Alles abrufen“." });
    else if (customer.usable) problems.push({ timeId: m.time.timeId, customer: label, reason: customer.usable });
    else ok.push(m.time);
  }
  return { billedInHaben: inHaben.size, ok, problems, customers };
}

export function timesPlan(billed: number | null, { billedInHaben, ok, problems, customers }: SortedTimes, archived = 0): TimesPlan {
  const sums = new Map<string, TimesPlan["customers"][number]>();
  for (const t of ok) {
    const customer = customers.get(t.customerId!)!;
    const row = sums.get(customer.id) ?? { name: customer.name, entries: 0, minutes: 0, amountCents: 0 };
    row.entries += 1;
    row.minutes += t.minutes;
    row.amountCents += billableAmount({ ...t, hourlyRateCents: t.hourlyRateCents ?? customer.rate });
    sums.set(customer.id, row);
  }
  return { billed, archived, billedInHaben, customers: [...sums.values()].sort((a, b) => a.name.localeCompare(b.name, "de")), problems, ready: ok.length };
}

export async function createTimes(
  actor: string,
  source: string,
  { ok, problems, customers }: SortedTimes,
): Promise<{ created: number; updated: number; failed: TimesPlan["problems"] }> {
  const result = { created: 0, updated: 0, failed: [...problems] };
  for (const t of ok) {
    const customer = customers.get(t.customerId!)!;
    try {
      const { created } = await upsertExternalServiceEntry(actor, {
        source,
        externalId: t.timeId,
        contactId: customer.id,
        workedOn: t.workedOn,
        minutes: t.minutes,
        description: t.description,
        hourlyRateCents: t.hourlyRateCents,
        nonBillable: t.nonBillable,
        billableMinutes: t.billableMinutes,
        project: t.project,
      });
      if (created) result.created += 1;
      else result.updated += 1;
    } catch (error) {
      result.failed.push({ timeId: t.timeId, customer: customer.name, reason: progressMessage(error) });
    }
  }
  return result;
}
