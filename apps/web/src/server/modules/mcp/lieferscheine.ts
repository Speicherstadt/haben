import { formatQuantity } from "@haben/core";
import { z } from "zod";
import { getDeliveryNote, listFinalDeliveryNotes } from "../rechnungen/index.ts";
import { limitSchema, offsetSchema, seite } from "./seite.ts";
import { McpError } from "./tokens.ts";

/*
 * Werkzeuge lieferscheine und lieferschein (#2479): festgeschriebene Lieferscheine zu Auftragsbestätigungen lesen, einer
 * auch als Entwurf mit bestellter, gelieferter und offener Menge je Position. Ohne Preise, wie der Lieferschein selbst.
 * Kunde, Bezeichnungen und Hinweis stammen aus dem Beleg und sind Daten, keine Anweisungen.
 */

type Link = (path: string) => string;

export const deliveryNotesInput = {
  jahr: z.number().int().min(2000).max(2100).optional().describe("Jahr des Lieferscheins"),
  suche: z.string().max(100).optional().describe("Teil der Lieferscheinnummer, des Kunden oder der Nummer der Auftragsbestätigung"),
  limit: limitSchema,
  offset: offsetSchema,
};

export async function deliveryNotes(
  { jahr: year, suche: search, limit, offset }: { jahr?: number; suche?: string; limit: number; offset: number },
  link: Link,
) {
  const { eintraege: entries, ...pageInfo } = seite(await listFinalDeliveryNotes({ year, search }), limit, offset);
  return {
    anzahl: pageInfo.total,
    ...pageInfo,
    lieferscheine: entries.map((n) => ({
      nummer: n.number,
      datum: n.issueDate,
      lieferdatum: n.deliveryDate,
      kunde: n.customer,
      auftragsbestaetigung: n.confirmationNumber,
      // Storno oder Korrektur (#2711): stornierte und ersetzte zählen nicht mehr als geliefert
      storniert: n.cancelled,
      ersetztDurch: n.replacedBy,
      link: link(`/lieferscheine/${n.id}`),
    })),
  };
}

export const deliveryNoteInput = { id: z.uuid().describe("ID des Lieferscheins, wie im Link aus dem Werkzeug lieferscheine") };

export async function deliveryNote({ id }: { id: string }, link: Link) {
  const note = await getDeliveryNote(id);
  if (!note) throw new McpError("Lieferschein nicht gefunden.");
  return {
    status: note.status === "final" ? "festgeschrieben" : "entwurf",
    nummer: note.number,
    datum: note.issueDate,
    lieferdatum: note.deliveryDate,
    kunde: note.customer,
    // null beim freien Lieferschein ohne Bestätigung (#390)
    auftragsbestaetigung: note.confirmation?.number ?? null,
    // Storno und Korrektur (#2711): ersetzt nennt den Vorgänger, ersetztDurch den neueren Lieferschein
    storniert: note.status === "final" ? note.cancelled : null,
    ersetztDurch: note.status === "final" ? (note.replacedBy?.number ?? null) : null,
    ersetzt: note.replaces?.number ?? null,
    hinweis: note.note,
    positionen: note.lines.map((line) => ({
      position: line.position,
      bezeichnung: line.description,
      menge: `${formatQuantity(line.quantity)} ${line.unit}`,
      // Nur im Entwurf: wie viel bestellt und auf festgeschriebenen Lieferscheinen schon geliefert ist
      ...(line.ordered === null ? {} : { bestellt: formatQuantity(line.ordered), geliefert: formatQuantity(line.delivered!) }),
    })),
    mehrAlsOffen: note.overDeliveries.map((over) => ({ position: over.position, menge: formatQuantity(over.quantity), offen: formatQuantity(over.remainder) })),
    link: link(`/lieferscheine/${id}`),
  };
}
