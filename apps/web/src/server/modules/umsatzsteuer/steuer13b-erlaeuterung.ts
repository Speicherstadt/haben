import { ACCOUNTS, periodRange, type VatPeriod } from "@haben/core";
import { sql } from "drizzle-orm";
import type { Db, Tx } from "../../db/index.ts";
import type { ReverseChargeSource } from "./vat-figures.ts";
import { parktSteuer13b } from "./vorsteuer-anteile.ts";

/*
 * Erläuterung unter Kz 46/47 und 67 für Belege, deren Steuer nach § 13b bis zur Ausführung geparkt ist (#2181): Ihre
 * Zeilen kommen aus den Umbuchungen im Zeitraum (Zuordnung, Verrechnung, Ausbuchung, Freigabe samt Gegenbuchungen), nicht
 * aus der Belegbuchung, damit die Erläuterung zum Journal passt. Je Beleg und Tag eine Zeile: Eine Freigabe und ihre
 * Gegenbuchung am selben Tag (Zahlung vor der Ausführung) heben sich auf und erscheinen nicht.
 */

const S03 = ACCOUNTS.SKR03;
const S04 = ACCOUNTS.SKR04;

/** Belege unter `ids`, deren Belegbuchung die Steuer nach § 13b geparkt hat (parktSteuer13b) */
export async function geparkte13b(q: Db | Tx, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await q.execute<{ id: string }>(sql`
    select distinct e.source_id as id
      from journal_entries e
      join journal_lines l on l.entry_id = e.id
     where e.source_type = 'document' and e.reverses_id is null
       and e.source_id in (${sql.join(
         ids.map((id) => sql`${id}`),
         sql`, `,
       )})
       and ${parktSteuer13b("l")}`);
  return new Set([...rows].map((r) => String(r.id)));
}

/** Zeilen der Umbuchungen im Zeitraum, je Beleg und Tag: Bemessungsgrundlage und Steuer an der Umsatzsteuer § 13b, die Vorsteuer § 13b */
export async function umbuchungen13b(period: VatPeriod, q: Db | Tx): Promise<ReverseChargeSource[]> {
  const { start, end } = periodRange(period);
  const rows = await q.execute<{
    date: string;
    document_id: string;
    supplier: string;
    number: string;
    rate: number;
    base: number;
    tax: number;
    deductible: number;
  }>(sql`
    with umbuchung as (
      select e.id, e.date, e.kontenrahmen,
             coalesce(
               case when e.source_type = 'freigabe' then e.source_id end,
               (select a.document_id from allocations a where e.source_type = 'allocation' and a.id = e.source_id),
               (select s.document_id from document_settlements s where e.source_type = 'verrechnung' and s.id = e.source_id),
               (select w.document_id from write_offs w where e.source_type = 'ausbuchung' and w.id = e.source_id)
             ) as document_id
        from journal_entries e
       where e.date >= ${start} and e.date < ${end} and e.source_type in ('freigabe', 'allocation', 'verrechnung', 'ausbuchung')
    )
    select u.date::text as date, d.id as document_id, coalesce(d.supplier_name, '') as supplier, coalesce(d.invoice_number, '') as number,
           (select a.tax_rate from document_amounts a where a.document_id = d.id order by abs(a.net) desc limit 1) as rate,
           coalesce(sum(coalesce(l.basis, 0)) filter (where l.account = case u.kontenrahmen when 'SKR03' then ${S03.ustRc} else ${S04.ustRc} end), 0)::bigint as base,
           coalesce(sum(l.credit - l.debit) filter (where l.account = case u.kontenrahmen when 'SKR03' then ${S03.ustRc} else ${S04.ustRc} end), 0)::bigint as tax,
           coalesce(sum(l.debit - l.credit) filter (where l.account = case u.kontenrahmen when 'SKR03' then ${S03.vorsteuerRc} else ${S04.vorsteuerRc} end), 0)::bigint as deductible
      from umbuchung u
      join documents d on d.id = u.document_id
      join journal_lines l on l.entry_id = u.id
     where exists (select 1 from journal_entries b join journal_lines bl on bl.entry_id = b.id
                    where b.source_type = 'document' and b.source_id = d.id and b.reverses_id is null
                      and ${parktSteuer13b("bl")})
     group by u.date, d.id, d.supplier_name, d.invoice_number
     order by u.date, d.id`);
  return [...rows]
    .map((r) => ({
      documentId: String(r.document_id),
      date: r.date,
      supplier: r.supplier,
      number: r.number,
      rate: Number(r.rate ?? 1900),
      base: Number(r.base),
      tax: Number(r.tax),
      deductible: Number(r.deductible),
      reverseCharge: "eu" as const,
    }))
    .filter((z) => z.base !== 0 || z.tax !== 0 || z.deductible !== 0);
}
