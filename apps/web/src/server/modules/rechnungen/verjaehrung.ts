import { type Cents, kalenderjahr, verjaehrtZumJahresende } from "@haben/core";
import { inArray } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";
import { owed } from "./forderung.ts";
import type { listInvoices } from "./invoices.ts";

/** Was die Übersicht zu den Forderungen meldet, die voraussichtlich zum Jahresende verjähren (#4379) */
export interface Verjaehrung {
  /** Zum 31.12. dieses Jahres */
  jahr: number;
  count: number;
  /** Summe der offenen Beträge */
  open: Cents;
  /** Die älteste, für den direkten Link bei genau einer */
  erste: { id: string; number: string; customer: string };
  /** Spätestes Rechnungsdatum der gezählten, grenzt die verlinkte Liste ein */
  bis: string;
}

type Liste = Awaited<ReturnType<typeof listInvoices>>;

/**
 * Offene, nicht ausgebuchte Forderungen, die voraussichtlich am 31.12. verjähren; null, wenn es keine gibt. Liest nur.
 * Offen ist, was der Kunde schuldet (`owed`, Korrekturen abgezogen); abgetretene gehören dem neuen Gläubiger. Die
 * Leistung steht nicht in der Rechnungsliste, ohne sie zählt das Rechnungsdatum.
 */
export async function verjaehrendeForderungen(liste: Liste, today: string): Promise<Verjaehrung | null> {
  const offen = owed(liste).filter((i) => i.status === "final" && i.kind === "rechnung" && !i.abgetreten && i.open > 0);
  if (offen.length === 0) return null;
  const leistungen = await db
    .select({ id: schema.invoices.id, am: schema.invoices.serviceDate, from: schema.invoices.serviceFrom, to: schema.invoices.serviceTo })
    .from(schema.invoices)
    .where(
      inArray(
        schema.invoices.id,
        offen.map((i) => i.id),
      ),
    );
  // `serviceDate` hält bei Ersatzrechnungen und Fremdrechnungen die ursprüngliche Leistung fest
  const leistungJeId = new Map(leistungen.map((l) => [l.id, l.am ?? l.to ?? l.from]));
  // Bei Raten zählt die Fälligkeit laut Rechnung, nicht die der nächsten offenen Rate
  const faellig = (i: Liste[number]) => i.raten?.faelligLautRechnung ?? i.dueDate;
  const treffer = offen
    .filter((i) => verjaehrtZumJahresende(leistungJeId.get(i.id) ?? i.issueDate, faellig(i), today))
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate));
  const [erste] = treffer;
  if (!erste) return null;
  return {
    jahr: kalenderjahr(today),
    count: treffer.length,
    open: treffer.reduce((sum, i) => sum + i.open, 0),
    erste: { id: erste.id, number: erste.number ?? "", customer: erste.customerLabel },
    bis: treffer.at(-1)!.issueDate,
  };
}
