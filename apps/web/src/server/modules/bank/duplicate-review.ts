import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { bankAccountIncludedSql, bankOpenAmountSql, separateDuplicateFetchesSql } from "../../db/bank-open.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { nichtPrivat } from "./privat-kennzeichnung.ts";
import { bankTransactionMatch } from "./search.ts";

export const duplicateDecisionSchema = z.discriminatedUnion("decision", [
  z.object({ id: z.uuid(), decision: z.enum(["duplicate", "distinct"]), requestId: z.uuid() }),
  z.object({ id: z.uuid(), decision: z.literal("pending"), decisionId: z.uuid() }),
]);
type DuplicateDecision = z.infer<typeof duplicateDecisionSchema>["decision"];
export type DuplicateDecisionInput = z.input<typeof duplicateDecisionSchema>;

export const manuelleDubletteSchema = z.object({ transactionId: z.uuid(), originalId: z.uuid(), requestId: z.uuid() });
export type ManuelleDubletteInput = z.input<typeof manuelleDubletteSchema>;
export const manuelleDublettensucheSchema = z.object({ transactionId: z.uuid(), suche: z.string().trim().max(120) });

const reviews = schema.bankDuplicateReviews;

async function sperreUmsatzpaar(tx: Tx, transactionId: string, originalId: string) {
  return tx
    .select({ id: schema.bankTransactions.id, accountId: schema.bankTransactions.bankAccountId })
    .from(schema.bankTransactions)
    .where(inArray(schema.bankTransactions.id, [transactionId, originalId]))
    .orderBy(asc(schema.bankTransactions.id))
    .for("update");
}

async function entscheidungBereitsErfasst(tx: Tx, data: z.output<typeof duplicateDecisionSchema>) {
  const { id, decision } = data;
  const decisions = schema.bankDuplicateDecisions;
  const same = decision === "pending" ? eq(decisions.reversesId, data.decisionId) : eq(decisions.id, data.requestId);
  const [already] = await tx
    .select({ id: decisions.id })
    .from(decisions)
    .where(and(eq(decisions.reviewId, id), eq(decisions.decision, decision), same));
  return Boolean(already);
}

async function entscheideGesperrtesPaar(tx: Tx, data: z.output<typeof duplicateDecisionSchema>) {
  // Die Ereignis-ID erkennt dieselbe Bestätigung auch nach ihrer Rücknahme wieder.
  if (await entscheidungBereitsErfasst(tx, data)) return;
  await tx.insert(schema.bankDuplicateDecisions).values({
    id: data.decision === "pending" ? undefined : data.requestId,
    reviewId: data.id,
    decision: data.decision,
    reversesId: data.decision === "pending" ? data.decisionId : null,
  });
}

export async function decideDuplicate(actor: string, input: DuplicateDecisionInput) {
  const data = duplicateDecisionSchema.parse(input);
  await withActor(actor, async (tx) => {
    const [review] = await tx.select().from(reviews).where(eq(reviews.id, data.id));
    if (!review) throw new UserError("Dublettenverdacht nicht gefunden.");
    await sperreUmsatzpaar(tx, review.transactionId, review.originalTransactionId);
    await entscheideGesperrtesPaar(tx, data);
  });
}

export async function markiereManuelleDublette(actor: string, input: ManuelleDubletteInput) {
  const { transactionId, originalId, requestId } = manuelleDubletteSchema.parse(input);
  if (transactionId === originalId) throw new UserError("Original muss ein anderer Umsatz sein.");
  await withActor(actor, async (tx) => {
    const paare = await sperreUmsatzpaar(tx, transactionId, originalId);
    if (paare.length !== 2 || paare[0]!.accountId !== paare[1]!.accountId) {
      throw new UserError("Beide Umsätze müssen zum selben Konto gehören.");
    }
    const vorhandene = await tx
      .select({
        id: reviews.id,
        transactionId: reviews.transactionId,
        manual: reviews.manual,
        aktiv: sql<boolean>`haben_active_bank_duplicate_decision(${reviews.id}) is not null`,
      })
      .from(reviews)
      .where(and(inArray(reviews.transactionId, [transactionId, originalId]), inArray(reviews.originalTransactionId, [transactionId, originalId])));
    const vorhanden = vorhandene.find((paar) => paar.manual && paar.transactionId === transactionId);
    if (vorhandene.some((paar) => !paar.manual || (paar.transactionId !== transactionId && paar.aktiv))) {
      if (vorhanden && (await entscheidungBereitsErfasst(tx, { id: vorhanden.id, decision: "duplicate", requestId }))) return;
      throw new UserError("Für diese Umsätze gibt es bereits eine Dublettenprüfung. Öffne die Prüfung im Umsatzdetail.");
    }
    const [review] = vorhanden
      ? [vorhanden]
      : await tx.insert(reviews).values({ transactionId, originalTransactionId: originalId, manual: true }).returning({ id: reviews.id });
    await entscheideGesperrtesPaar(tx, { id: review!.id, decision: "duplicate", requestId });
  });
}

export async function manuelleDublettenOriginale({ transactionId, suche }: z.output<typeof manuelleDublettensucheSchema>) {
  const t = schema.bankTransactions;
  const ganzOffen = and(ne(t.amount, 0), eq(bankOpenAmountSql, t.amount), nichtPrivat());
  const [umsatz] = await db
    .select({ accountId: t.bankAccountId, bookingDate: t.bookingDate, amount: t.amount })
    .from(t)
    .where(and(eq(t.id, transactionId), ganzOffen, bankAccountIncludedSql("bank_transactions.bank_account_id")));
  if (!umsatz) return [];

  return db
    .select({ id: t.id, bookingDate: t.bookingDate, amount: t.amount, currency: t.currency, counterpartyName: t.counterpartyName, purpose: t.purpose })
    .from(t)
    .where(
      and(
        eq(t.bankAccountId, umsatz.accountId),
        ne(t.id, transactionId),
        ganzOffen,
        suche ? bankTransactionMatch(suche) : undefined,
        sql`not haben_bank_duplicate_import_blocked(${transactionId}::uuid, ${t.id}, true)`,
        sql`haben_bank_duplicate_block_reason(${transactionId}::uuid, ${t.id}) is null`,
        sql`haben_bank_duplicate_offen_block_reason(${transactionId}::uuid, ${t.id}, true) is null`,
        sql`not exists (select 1 from bank_duplicate_reviews r
        where least(r.transaction_id, r.original_transaction_id) = least(${transactionId}::uuid, ${t.id})
          and greatest(r.transaction_id, r.original_transaction_id) = greatest(${transactionId}::uuid, ${t.id})
          and (not r.manual or (r.transaction_id <> ${transactionId}::uuid and haben_active_bank_duplicate_decision(r.id) is not null)))`,
      ),
    )
    .orderBy(desc(eq(t.amount, umsatz.amount)), asc(sql`abs(${t.bookingDate} - ${umsatz.bookingDate}::date)`), desc(t.bookingDate), asc(t.id))
    .limit(40);
}

export async function duplicateReviewsForTransaction(id: string) {
  return Array.from(
    await db.execute<{
      id: string;
      decision: DuplicateDecision;
      decisionId: string | null;
      requestId: string;
      sharedFetch: boolean;
      confirmationBlockReason: string | null;
      originalId: string;
      originalPurpose: string | null;
      originalName: string | null;
      originalDate: string;
    }>(sql`
    select dupe.id, original.id as "originalId", original.purpose as "originalPurpose",
      original.counterparty_name as "originalName", original.booking_date::text as "originalDate",
      coalesce(d.decision, 'pending') as decision, d.id as "decisionId",
      gen_random_uuid()::text as "requestId",
      haben_bank_duplicate_import_blocked(dupe.transaction_id, dupe.original_transaction_id, dupe.manual) as "sharedFetch",
      case when d.decision is distinct from 'distinct' then
        haben_bank_duplicate_block_reason(dupe.transaction_id, dupe.original_transaction_id)
      end as "confirmationBlockReason"
    from bank_duplicate_reviews dupe join bank_transactions original on original.id = dupe.original_transaction_id
    left join bank_duplicate_decisions d on d.id = haben_active_bank_duplicate_decision(dupe.id)
    where dupe.transaction_id = ${id} and (d.id is not null or (not dupe.manual and not haben_bank_duplicate(dupe.transaction_id) and ${separateDuplicateFetchesSql}))
    order by dupe.created_at, dupe.id
  `),
  );
}
