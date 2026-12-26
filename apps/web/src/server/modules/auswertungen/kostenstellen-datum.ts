import type { KostenstellenDatum } from "@haben/core";
import { eq, sql, type SQL } from "drizzle-orm";
import { schema } from "../../db/index.ts";

/*
 * Datumsbezug der Kostenstellenauswertung (#3669): das Datum, mit dem eine Buchung bei „Belegdatum“ und „Leistungsdatum“ zählt.
 * Festgelegt in https://github.com/Speicherstadt/haben/issues/3669:
 *
 * 1. Folgebuchungen (Zahlung, Skonto, Kursdifferenz, Ausbuchung, Verrechnung) zählen mit ihrer Rechnung bzw. ihrem Beleg.
 * 2. Storno und Korrektur zählen beim Leistungsdatum wie die ursprüngliche Rechnung, beim Belegdatum mit ihrem eigenen.
 * 3. Ein Leistungszeitraum steht ganz an seinem letzten Tag, wie leistungsdatum() in @haben/core.
 * 4. Ohne Rechnung oder Beleg gilt das Buchungsdatum.
 *
 * Je Buchung entsteht genau eine Zeile: Ohne Zeitraumgrenze sind die Summen deshalb dieselben wie nach Buchungsdatum.
 */

const e = schema.journalEntries;

/** Rechnung bzw. Beleg jeder Buchung; leer ohne beide. Die Quelle einer Verrechnung ist ihre Zeile, also genau eine Seite. */
const ZIELE = sql`
  select ${e.id} as entry_id, ${e.date} as gebucht, ${e.sourceType} as quelle, u.date as urspruenglich,
    coalesce(case when ${e.sourceType} = 'invoice' then ${e.sourceId} end, a.invoice_id, w.invoice_id, c.invoice_id, rv.invoice_id, geteilt.invoice_id) as invoice_id,
    coalesce(case when ${e.sourceType} in ('document', 'freigabe', 'belegzahlung') then ${e.sourceId} end,
      a.document_id, w.document_id, c.document_id, bv.document_id, geteilt.document_id) as document_id
  from ${e}
  left join journal_entries u on u.id = ${e.reversesId}
  left join allocations a on ${e.sourceType} = 'allocation' and a.id = ${e.sourceId}
  left join write_offs w on ${e.sourceType} = 'ausbuchung' and w.id = ${e.sourceId}
  left join cash_entries c on ${e.sourceType} = 'kasse' and c.id = ${e.sourceId}
  left join invoice_settlements rv on ${e.sourceType} = 'verrechnung' and rv.id = ${e.sourceId}
  left join document_settlements bv on ${e.sourceType} = 'verrechnung' and bv.id = ${e.sourceId}
  -- Kursgewinn einer Zahlung: ein eigener Teil der Aufteilung ohne Rechnung. Er gehört zu ihr, wenn die Aufteilung nur eine nennt
  left join lateral (
    select (array_agg(t.invoice_id))[1] as invoice_id, (array_agg(t.document_id))[1] as document_id
    from allocations t
    where a.kind::text = 'kursdifferenz' and t.split_id = a.split_id and coalesce(t.invoice_id, t.document_id) is not null
    having count(distinct coalesce(t.invoice_id, t.document_id)) = 1
  ) geteilt on true`;

/** Jede Rechnung mit dem Anfang ihrer Korrekturkette */
const KETTE = sql`kette(id, anfang) as (
  select id, id from invoices where corrects_id is null
  union all
  select k.id, v.anfang from invoices k join kette v on k.corrects_id = v.id)`;

const leistungstag = (r: SQL) => sql`coalesce(${r}.service_date, ${r}.service_to, ${r}.service_from, ${r}.issue_date)`;

/**
 * Leistungsdatum nach dem Anfang der Kette. Den Erlös einer Anzahlung bei Bilanzierung bucht Haben erst mit der Leistung der
 * Schlussrechnung (advance-invoice.ts), an der Quelle steht aber die Anzahlung: Es zählt der Leistungstag der Schlussrechnung.
 */
const LEISTUNG = sql`
  with recursive ${KETTE}
  select z.entry_id, coalesce(schluss.tag, ${leistungstag(sql`r`)}, d.service_to, d.service_from, d.document_date, z.gebucht) as datum
  from (${ZIELE}) z
  left join kette on kette.id = z.invoice_id
  left join invoices r on r.id = kette.anfang
  left join documents d on d.id = z.document_id
  left join lateral (
    select min(${leistungstag(sql`s`)}) as tag
    from invoice_lines p join invoices s on s.id = p.invoice_id
    where r.advance_type = 'anzahlung' and r.advance_accounting = 'deferred' and p.deduction_of = r.id
      and s.kind = 'rechnung' and s.status = 'final' and s.replaces_invoice_id is null
  ) schluss on true`;

/**
 * Belegdatum der Rechnung bzw. des Belegs. Zwei Gegenbuchungen haben keinen eigenen Beleg:
 *
 * - Das Storno eines Eingangsbelegs hebt ihn im selben Zeitraum auf, solange der nicht gemeldet ist (cancellationDate, gleiches
 *   Buchungsdatum): Es zählt dann mit dem Beleg, sonst am Tag des Stornos.
 * - Die Korrektur einer Rechnung mit späterer Leistung bei Bilanzierung bucht Haben an der ursprünglichen Rechnung
 *   (advance-vat.ts): Sie zählt am Tag der Korrektur.
 */
const BELEG = sql`
  with recursive ${KETTE}
  select z.entry_id, case
      when z.quelle = 'document' and z.gebucht <> z.urspruenglich then z.gebucht
      when z.quelle = 'invoice' and r.advance_accounting = 'deferred' and korrektur.tag is not null then z.gebucht
      else coalesce(r.issue_date, d.document_date, z.gebucht)
    end as datum
  from (${ZIELE}) z
  left join invoices r on r.id = z.invoice_id
  left join documents d on d.id = z.document_id
  -- Als Join statt exists: Je Buchung die Kette zu durchsuchen dauert bei tausenden Rechnungen Sekunden
  left join (
    select distinct kette.anfang, k.issue_date as tag
    from kette join invoices k on k.id = kette.id
    where k.id <> kette.anfang and k.status = 'final'
  ) korrektur on korrektur.anfang = r.id and korrektur.tag = z.gebucht`;

/** Datum einer Buchung und, außer beim Buchungsdatum, die Unterabfrage, die es liefert (Spalten entry_id und datum) */
export interface Datumsbezug {
  datum: SQL;
  tabelle: SQL | null;
}

export function datumsbezug(modus: Exclude<KostenstellenDatum, "euer">): Datumsbezug {
  if (modus === "buchung") return { datum: sql`${e.date}`, tabelle: null };
  return { datum: sql`bezug.datum`, tabelle: sql`(${modus === "beleg" ? BELEG : LEISTUNG}) bezug` };
}

export const zurBuchung = eq(sql`bezug.entry_id`, e.id);
