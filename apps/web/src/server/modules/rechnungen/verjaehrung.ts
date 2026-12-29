import { type Cents, kalenderjahr, verjaehrtZumJahresende } from "@haben/core";
import { inArray } from "drizzle-orm";
import { db, schema } from "../../db/index.ts";

/** Was die Übersicht zu den Forderungen meldet, die voraussichtlich zum Jahresende verjähren (#4379) */
export interface Verjaehrung {
  /** Zum 31.12. dieses Jahres */
  jahr: number;
  count: number;
  /** Summe der offenen Beträge */
  open: Cents;
  /** Die älteste, für den direkten Link bei genau einer */
  erste: { id: string; number: string; customer: string };
}

interface Forderung {
  id: string;
  number: string | null;
  customer: string;
  status: string;
  issueDate: string;
  dueDate: string;
  raten: { faelligLautRechnung: string } | null;
  open: Cents;
}

/**
 * Offene, nicht ausgebuchte Forderungen (`open` zieht Ausbuchungen ab), die voraussichtlich am 31.12. verjähren; null,
 * wenn es keine gibt. Liest nur. Die Leistung steht nicht in der Rechnungsliste, ohne sie zählt das Rechnungsdatum.
 */
export async function verjaehrendeForderungen(liste: Forderung[], today: string): Promise<Verjaehrung | null> {
  const offen = liste.filter((i) => i.status === "final" && i.open > 0);
  if (offen.length === 0) return null;
  const leistungen = await db
    .select({ id: schema.invoices.id, from: schema.invoices.serviceFrom, to: schema.invoices.serviceTo })
    .from(schema.invoices)
    .where(
      inArray(
        schema.invoices.id,
        offen.map((i) => i.id),
      ),
    );
  const leistungJeId = new Map(leistungen.map((l) => [l.id, l.to ?? l.from]));
  // Bei Raten zählt die Fälligkeit laut Rechnung, nicht die der nächsten offenen Rate
  const faellig = (i: Forderung) => i.raten?.faelligLautRechnung ?? i.dueDate;
  const treffer = offen
    .filter((i) => verjaehrtZumJahresende(leistungJeId.get(i.id) ?? i.issueDate, faellig(i), today))
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate));
  const [erste] = treffer;
  if (!erste) return null;
  return {
    jahr: kalenderjahr(today),
    count: treffer.length,
    open: treffer.reduce((sum, i) => sum + i.open, 0),
    erste: { id: erste.id, number: erste.number ?? "", customer: erste.customer },
  };
}
