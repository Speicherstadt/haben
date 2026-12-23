import { kalenderjahr, paidTaxShares, recordedTaxShares, type BasisPoints, type InvoiceTotals, type TaxShare } from "@haben/core";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { invoiceTaxReader, invoiceTotalsById, mixeNachVerrechnungen, verrechnungsZeilen } from "../rechnungen/index.ts";
import type { VorgangZeile } from "./abgleich-vorgang.ts";

/*
 * Vorgang gegen Buchung: Zahlungen von vor #3862. Berichtigt eine verrechnete Korrektur einen Steuersatz (19 % auf 7 %), trägt
 * die Zahlung danach auch den neuen Satz. Bis #3862 fehlte er: Bei Ist buchten Zahlungen und Bareinnahmen die Steuer nur zu
 * den Sätzen der Rechnung, bei Soll Skonto und Forderungsausfall ihre Berichtigung. Haben ändert diese Buchungen nicht von
 * selbst, der Abgleich nennt sie. Eine spätere Zahlung auf dieselbe Rechnung rechnet gegen alles bis dahin Erfasste und
 * gleicht den Fehler aus (settlementTaxShares); dann ist nichts mehr zu nennen.
 *
 * Rechnungen mit Anzahlungsplan stehen hier nicht: Ihre Steuer bucht der Plan, nicht die Zahlung.
 */

interface Ausgleich {
  zahlung: boolean;
  id: string;
  datum: string;
  betrag: number;
  hebtAuf: string | null;
  /** Gespeicherter Anteil, falls er zu dieser Rechnung gerechnet ist */
  anteile: TaxShare[] | null;
  /** Zahl der Verrechnungszeilen der Rechnung, die es beim Buchen schon gab */
  verrechnungenDavor: number;
}

async function ausgleicheJe(ids: string[], q: Db | Tx): Promise<Map<string, Ausgleich[]>> {
  const rows = await q.execute<{
    invoice_id: string;
    zahlung: boolean;
    id: string;
    datum: string;
    amount: string;
    reverses_id: string | null;
    anteile: TaxShare[] | null;
    davor: number;
  }>(sql`
    select x.invoice_id, x.zahlung, x.id, x.datum::text, x.amount, x.reverses_id,
      case when x.tax_shares_invoice_id = x.invoice_id then x.tax_shares end as anteile,
      (select count(*)::int from invoice_settlements s where s.invoice_id = x.invoice_id and s.created_at < x.created_at) as davor
    from (
      select a.invoice_id, true as zahlung, a.id, coalesce(a.date, b.booking_date) as datum, a.amount, a.reverses_id, a.tax_shares, a.tax_shares_invoice_id, a.created_at
        from allocations a join bank_transactions b on b.id = a.transaction_id where a.invoice_id in ${ids}
      union all select invoice_id, true, id, date, amount, reverses_id, tax_shares, tax_shares_invoice_id, created_at from cash_entries where invoice_id in ${ids}
      union all select invoice_id, false, id, date, amount, reverses_id, tax_shares, tax_shares_invoice_id, created_at from write_offs where invoice_id in ${ids}
    ) x order by x.created_at, x.id`);
  const result = new Map<string, Ausgleich[]>();
  for (const r of rows) {
    const ausgleich = {
      zahlung: r.zahlung,
      id: r.id,
      datum: r.datum,
      betrag: Number(r.amount),
      hebtAuf: r.reverses_id,
      anteile: r.anteile,
      verrechnungenDavor: r.davor,
    };
    result.set(r.invoice_id, [...(result.get(r.invoice_id) ?? []), ausgleich]);
  }
  return result;
}

/** Verrechnete Rechnungen, denen eine Gegenrechnung einen neuen Steuersatz bringt, mit dem, was die Prüfung braucht */
async function mitNeuemSatz(q: Db | Tx) {
  const i = schema.invoices;
  const rechnungen = await q
    .select()
    .from(i)
    .where(
      and(
        eq(i.status, "final"),
        isNull(i.variant),
        isNull(i.advanceAccounting),
        inArray(i.id, q.select({ id: schema.invoiceSettlements.invoiceId }).from(schema.invoiceSettlements)),
      ),
    );
  if (rechnungen.length === 0) return [];
  const ids = rechnungen.map((r) => r.id);
  const totals = await invoiceTotalsById(ids, q);
  const zeilen = await verrechnungsZeilen(ids, q);
  const gegen = await invoiceTotalsById([...new Set(zeilen.map((z) => z.counterInvoiceId))], q);
  return rechnungen.flatMap((invoice) => {
    const eigene = zeilen.filter((z) => z.invoiceId === invoice.id);
    const saetze = totals.get(invoice.id)!.taxes.map((t) => t.rate);
    const neu = eigene.some((z) => gegen.get(z.counterInvoiceId)?.taxes.some((t) => !saetze.includes(t.rate)));
    /** Stände des Mix nach den ersten `anzahl` Verrechnungszeilen, vorn der letzte */
    const mixe = (anzahl = eigene.length) => mixeNachVerrechnungen(totals.get(invoice.id)!, eigene.slice(0, anzahl), gegen);
    return neu ? [{ invoice, totals: totals.get(invoice.id)!, mixe }] : [];
  });
}

const netto = (anteile: readonly TaxShare[], satz: BasisPoints) => anteile.filter((s) => s.rate === satz).reduce((summe, s) => summe + s.base, 0);

/** Ob der Mix beim Buchen einen Satz hatte, den die Rechnung nicht hat und der im gespeicherten Anteil fehlt */
const ohneNeuenSatz = (a: Ausgleich, totals: InvoiceTotals, damals: InvoiceTotals) =>
  a.anteile !== null &&
  damals.taxes.some((t) => !totals.taxes.some((eigener) => eigener.rate === t.rate) && !a.anteile!.some((gebucht) => gebucht.rate === t.rate));

/**
 * Je Rechnung und Satz das Entgelt, das ihre Zahlungen (bei Soll ihre Ausbuchungen) tragen, gegen den Anteil am Mix nach den
 * Verrechnungen; nur wo beides abweicht und eine Buchung ohne den neuen Satz noch gilt. Zählt im Jahr der letzten davon.
 */
export async function zahlungenOhneNeuenSatz(year: number, q: Db | Tx): Promise<VorgangZeile[]> {
  const rechnungen = await mitNeuemSatz(q);
  if (rechnungen.length === 0) return [];
  const ausgleiche = await ausgleicheJe(
    rechnungen.map((r) => r.invoice.id),
    q,
  );
  const taxes = invoiceTaxReader(q);
  const result: VorgangZeile[] = [];
  for (const { invoice, totals, mixe } of rechnungen) {
    const alle = ausgleiche.get(invoice.id) ?? [];
    const ist = (await taxes.paymentPostingMode(invoice)) === "ist";
    const aufgehoben = new Set(alle.map((a) => a.hebtAuf));
    const letzte = alle
      .filter((a) => a.zahlung === ist && !a.hebtAuf && !aufgehoben.has(a.id) && ohneNeuenSatz(a, totals, mixe(a.verrechnungenDavor)[0]!))
      .map((a) => a.datum)
      .sort()
      .at(-1);
    if (!letzte || kalenderjahr(letzte) !== year) continue;
    const erfasst = (zahlung: boolean) =>
      alle.filter((a) => a.zahlung === zahlung).flatMap((a) => a.anteile ?? recordedTaxShares(totals, a.betrag, null, mixe(a.verrechnungenDavor)));
    const gebucht = erfasst(ist);
    const uebrige = erfasst(!ist);
    const soll = paidTaxShares(
      mixe()[0]!,
      alle.reduce((summe, a) => summe + a.betrag, 0),
    );
    for (const satz of [...new Set([...gebucht, ...soll].map((s) => s.rate))].sort((a, b) => b - a)) {
      const journal = netto(gebucht, satz);
      const vorgang = netto(soll, satz) - netto(uebrige, satz);
      if (journal === vorgang) continue;
      result.push({
        zeitraum: letzte.slice(0, 7),
        posten: `Rechnung ${invoice.number ?? "ohne Nummer"} (${ist ? "Zahlung" : "Ausbuchung"} nach der Verrechnung): Entgelt zu ${satz / 100} %`,
        schluessel: `rechnung:${invoice.id}:neuer-satz:${satz}`,
        journal,
        vorgang,
      });
    }
  }
  return result;
}
