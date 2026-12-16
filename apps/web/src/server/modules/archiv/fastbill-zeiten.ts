import { type FbProject, isFbTimeBilled, mapFbTime } from "@haben/import";
import { schema } from "../../db/index.ts";
import { withFastbillRequest } from "./fastbill-anfrage.ts";
import { createTimes, sortTimes, type TimesPlan, timesPlan } from "./umzug-zeiten.ts";

/*
 * Offene Zeiten aus FastBill als Zeiteinträge (#1522, docs/fastbill.md#offene-zeiten): Die Vorschau holt Zeiten und
 * Projekte und zeigt je Kunde Anzahl, Dauer und Summe, dazu was nicht geht. Übernehmen holt sie noch einmal und legt die
 * Einträge an (Quelle fastbill, Kennung TIME_ID, umzug-zeiten.ts). Abgerechnete Zeiten aus FastBill (mit INVOICE_ID)
 * bleiben draußen, sie stecken in den archivierten Rechnungen.
 */

const SOURCE = "fastbill";

export type FastbillTimesPlan = TimesPlan;

async function load() {
  const { times, projects } = await withFastbillRequest("Zeiten", async (client) => {
    const projectList = new Map<string, FbProject>();
    for await (const p of client.projects()) projectList.set(String(p.PROJECT_ID), p);
    const timeList = [];
    for await (const t of client.times()) timeList.push(t);
    return { times: timeList, projects: projectList };
  });
  const open = times.filter((t) => !isFbTimeBilled(t));
  const sorted = await sortTimes(
    SOURCE,
    schema.contacts.fastbillId,
    open.map((t) => mapFbTime(t, projects)),
  );
  return { billed: times.length - open.length, sorted };
}

export async function previewFastbillTimes(): Promise<FastbillTimesPlan> {
  const { billed, sorted } = await load();
  return timesPlan(billed, sorted);
}

export async function importFastbillTimes(actor: string) {
  const { sorted } = await load();
  return createTimes(actor, SOURCE, sorted);
}
