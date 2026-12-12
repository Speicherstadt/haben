import { advanceScope, advanceScopeIds } from "./advance-receivables-scope.ts";
import { advanceReceivables, gewinnermittlungImJahr, recordedTaxShares, type DeferredSettlement } from "@haben/core";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { invoiceTotalsById } from "./invoice-taxes.ts";

/** Die tatsächlichen Datums-/Centwerte derselben Nebenbücher; ein späterer Zuordnungszeitpunkt ist kein Zuflussdatum. */
async function settlementsAt(ids: string[], cutoff: string, q: Db | Tx): Promise<DeferredSettlement[]> {
  const totals = await invoiceTotalsById(ids, q);
  const rows = await q.execute<{
    invoice_id: string;
    date: string;
    amount: number;
    kind: "payment" | "writeOff";
    tax_shares: typeof schema.allocations.$inferSelect.taxShares;
    tax_shares_invoice_id: string | null;
  }>(sql`select a.invoice_id,coalesce(a.date,b.booking_date)::text as date,a.amount,'payment' as kind,a.tax_shares,a.tax_shares_invoice_id
    from allocations a join bank_transactions b on b.id=a.transaction_id
    -- Gegenzeile einer Aufhebung am eigenen Tag wie im Journal (#782), sonst am Buchungstag des Umsatzes
    where a.invoice_id in ${ids} and coalesce(a.date,b.booking_date) <= ${cutoff}
    union all select invoice_id,date::text,amount,'payment',tax_shares,tax_shares_invoice_id
      from cash_entries where invoice_id in ${ids} and date <= ${cutoff}
    union all select invoice_id,date::text,amount,'writeOff',tax_shares,tax_shares_invoice_id
      from write_offs where invoice_id in ${ids} and date <= ${cutoff}`);
  return [...rows].map((row) => {
    // Beträge sind bigint und kommen als Text aus dem Treiber; recordedTaxShares vergleicht Zahlen (#2587)
    const amount = Number(row.amount);
    return {
      invoiceId: row.invoice_id,
      date: row.date,
      amount,
      kind: row.kind,
      net: recordedTaxShares(totals.get(row.invoice_id)!, amount, row.tax_shares_invoice_id === row.invoice_id ? row.tax_shares : null).reduce(
        (sum, share) => sum + share.base,
        0,
      ),
    };
  });
}

/** Nur der additive Bilanzweg; Quelle für OPOS, Journalgegenprobe und Restlaufzeiten. */
export async function advanceReceivablesAt(cutoff: string, q: Db | Tx = db, includeTransitions = true) {
  const [company] = await q
    .select({ rechtsform: schema.company.rechtsform, bilanzAbJahr: schema.company.bilanzAbJahr, bilanzEinstieg: schema.company.bilanzEinstieg })
    .from(schema.company)
    .where(eq(schema.company.id, 1));
  if (!company || gewinnermittlungImJahr(company, Number(cutoff.slice(0, 4))) !== "bilanz") return advanceReceivables([], [], [], cutoff);
  const legacyBefore = includeTransitions && company.bilanzEinstieg === "wechsel" && company.bilanzAbJahr !== null ? `${company.bilanzAbJahr}-01-01` : null;
  const scope = await advanceScopeIds(q, legacyBefore);
  if (!scope.length) return advanceReceivables([], [], [], cutoff);
  const i = schema.invoices;
  const rows = await q
    .select({
      id: i.id,
      correctsId: i.correctsId,
      replacesInvoiceId: i.replacesInvoiceId,
      kind: i.kind,
      variant: i.variant,
      advanceType: i.advanceType,
      advanceAccounting: i.advanceAccounting,
      number: sql<string>`coalesce(${i.number},'')`,
      party: sql<string>`coalesce(${i.buyer}->>'name',${schema.contacts.name},'–')`,
      issueDate: i.issueDate,
      dueDate: i.dueDate,
      serviceFrom: i.serviceFrom,
      serviceTo: i.serviceTo,
      serviceDate: i.serviceDate,
      gross: i.gross,
    })
    .from(i)
    .leftJoin(schema.contacts, eq(schema.contacts.id, i.contactId))
    .where(inArray(i.id, scope))
    .orderBy(asc(i.createdAt), asc(i.id));
  const alle = rows.map(({ serviceDate, serviceTo, serviceFrom, ...invoice }) => ({
    ...invoice,
    performanceDate: serviceDate ?? serviceTo ?? serviceFrom ?? invoice.issueDate,
  }));
  const deductions = await q
    .select({ invoiceId: schema.invoiceLines.invoiceId, advanceId: schema.invoiceLines.deductionOf })
    .from(schema.invoiceLines)
    .where(and(inArray(schema.invoiceLines.invoiceId, scope), isNotNull(schema.invoiceLines.deductionOf)));
  const { invoices, finalMembers, legacyFinals } = advanceScope(alle, company, legacyBefore, deductions);
  const ids = invoices.map((i) => i.id);
  if (!ids.length) return advanceReceivables([], [], [], cutoff);
  const settled = await settlementsAt(ids, cutoff, q);
  const deducts = deductions.map((d) => ({ ...d, advanceId: d.advanceId! }));
  const stand = advanceReceivables(invoices, settled, deducts, cutoff);
  if (!legacyFinals.size) return stand;
  // Der bestehende Rechnungslader übernimmt alte Schlussbelege samt Storno-Erstattungen. Keine zweite OPOS-Kette daraus machen.
  const finals = advanceReceivables(
    invoices.filter((i) => finalMembers.has(i.id)),
    settled,
    deducts,
    cutoff,
  );
  return {
    ...stand,
    invoiceIds: stand.invoiceIds.filter((id) => !finalMembers.has(id)),
    positions: stand.positions.filter((p) => !legacyFinals.has(p.originId)),
    receivables: stand.receivables - finals.receivables,
    requests: stand.requests - finals.requests,
    unbilled: stand.unbilled - finals.unbilled,
    netAdvances: stand.netAdvances - finals.netAdvances,
  };
}
