import { type SQL, sql } from "drizzle-orm";

const REPLACES = { delivery_notes: sql.raw("replaces_id"), invoices: sql.raw("replaces_invoice_id") };

/**
 * Wert über einen Beleg und seine Vorgänger; `value` liest ihre Zeilen als `b` und den Abstand zum Beleg als `chain.depth`.
 * Eine Korrektur des Lieferscheins und eine Ersatzrechnung stehen für denselben Vorgang wie der Beleg, den sie ersetzen.
 */
function overChain<T>(table: keyof typeof REPLACES, id: SQL, value: SQL): SQL<T> {
  const from = sql.raw(table);
  const replaces = REPLACES[table];
  return sql<T>`(
    with recursive chain as (
      select b.id, b.${replaces} as previous, 0 as depth from ${from} b where b.id = ${id}
      union all
      select b.id, b.${replaces}, chain.depth + 1 from chain join ${from} b on b.id = chain.previous
    ) select ${value} from chain join ${from} b on b.id = chain.id)`;
}

/** Wann der erste Beleg der Kette entstand, in Millisekunden */
export const firstCreated = (table: keyof typeof REPLACES, id: SQL) =>
  overChain<number>(table, id, sql`floor(extract(epoch from min(b.created_at)) * 1000)::float8`);

/** Datum der ersten Rechnung der Kette: Ohne Leistungszeitraum nennt auch die Ersatzrechnung dessen Leistung */
export const firstIssueDate = (id: SQL) => overChain<string>("invoices", id, sql`(array_agg(b.issue_date order by chain.depth desc))[1]`);

/** Lieferdaten der Lieferscheine, die dieser ersetzt */
export const earlierDeliveryDates = (id: SQL) =>
  overChain<string[]>("delivery_notes", id, sql`coalesce(jsonb_agg(b.document ->> 'deliveryDate') filter (where chain.depth > 0), '[]')`);
