import { db, schema } from "../../db/index.ts";
import { today } from "../../today.ts";
import type { BetriebsStatus } from "../betrieb/index.ts";
import { listFristen } from "../finanzamt/index.ts";
import { invoiceSummary } from "../rechnungen/index.ts";
import { type NaechsteFrist, naechsteFrist } from "./naechste-frist.ts";

/**
 * Was in der Firma ansteht, für die Kachel im Firmenportal (#4220). Verlässt die Instanz, deshalb nur eine Anzahl, der Name
 * einer Frist und ihr Tag: keine Beträge, Kunden oder Rechnungsnummern.
 */
export interface Anstehend {
  /** Wann die Instanz das berechnet hat (ISO 8601); das Firmenportal blendet Angaben aus, die älter als ein Tag sind */
  stand: string;
  /** Wie auf der Übersicht der Instanz: festgeschrieben, offen und ihr Zahlungsziel vorbei */
  ueberfaelligeRechnungen: number;
  /** Die früheste offene Frist, auch eine überfällige; null, wenn keine offen ist */
  naechsteFrist: NaechsteFrist | null;
}

/** Ausgabe von `haben status --json` */
export interface InstanzStatus extends BetriebsStatus {
  /** null, solange die Firmendaten noch nie angelegt wurden oder die Angaben sich nicht lesen ließen */
  anstehend: Anstehend | null;
}

export async function anstehend(now = new Date()): Promise<Anstehend | null> {
  // Die Fristen laden die Firmendaten und legen dabei eine leere Firma an; der Stand soll nur lesen
  const firma = await db.select({ id: schema.company.id }).from(schema.company).limit(1);
  if (firma.length === 0) return null;
  const heute = today(now);
  const [rechnungen, fristen] = await Promise.all([invoiceSummary(heute), listFristen(heute)]);
  return { stand: now.toISOString(), ueberfaelligeRechnungen: rechnungen.overdueCount, naechsteFrist: naechsteFrist(fristen) };
}
