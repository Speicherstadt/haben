import {
  ACCOUNTS,
  DARLEHEN_LAUFZEIT_KEYS,
  DARLEHEN_TEIL_KEYS,
  DARLEHEN_ZWECK_KEYS,
  DARLEHENSGEBER_KEYS,
  darlehenPosting,
  darlehenStichtagFehler,
  darlehenTeilFehler,
  darlehenText,
  darlehenTiefstand,
  type Cents,
  type DarlehenTeil,
  type Kontenrahmen,
  type PostingLine,
  inCents,
  zinsElternDesDarlehens,
} from "@haben/core";
import { eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { UserError } from "../../errors.ts";
import { loadOwnAccount, ownAccountAssignmentProblem } from "../eigene-konten/index.ts";
import { listCostCenters, loadCostCenterCodes, type CostCenterAssignment, type CostCenterCodes } from "../kostenstellen/index.ts";
import { darlehenBewegungen, listLoans, restschuld } from "./darlehen-bestand.ts";

/*
 * Darlehen (Roadmap Platz 13): anlegen, Bestand je Darlehen und die Buchung eines Bankumsatzes als Auszahlung, Tilgung,
 * Zinsen oder Gebühren (packages/core/src/darlehen.ts). Den Bestand rechnet darlehen-bestand.ts.
 */

export class DarlehenError extends UserError {}

export const loanSchema = z.object({
  name: z.string().trim().min(1, "Der Name fehlt.").max(100),
  lender: z.enum(DARLEHENSGEBER_KEYS),
  term: z.enum(DARLEHEN_LAUFZEIT_KEYS),
  purpose: z.enum(DARLEHEN_ZWECK_KEYS),
  /** Restschuld eines laufenden Darlehens am Stichtag; 0 bei einem neuen, das im Bankabgleich ausgezahlt wird */
  openingBalance: inCents(z.number().int().min(0)),
  openingDate: z.iso.date().nullable(),
  defaultKost1Id: z.uuid().nullish(),
  defaultKost2Id: z.uuid().nullish(),
  interestOwnAccountId: z.uuid().nullish(),
});

export const loanDefaultsSchema = z.object({
  id: z.uuid(),
  defaultKost1Id: z.uuid().nullable(),
  defaultKost2Id: z.uuid().nullable(),
  interestOwnAccountId: z.uuid().nullable(),
});

export const loanPartSchema = z.object({ loanId: z.uuid(), part: z.enum(DARLEHEN_TEIL_KEYS) });

type Darlehenszeile = Pick<typeof schema.loans.$inferSelect, "lender" | "term" | "purpose">;

const alsDarlehen = (loan: Darlehenszeile) => ({ geber: loan.lender, laufzeit: loan.term, zweck: loan.purpose });

/** Ein eigenes Zinskonto (#3593) erbt vom Zinskonto des Darlehens; ein archiviertes nimmt nur ein Darlehen, das es schon hat (`current`) */
async function zinskontoPruefen(tx: Tx, loan: Darlehenszeile, ownAccountId: string | null, current: string | null = null): Promise<void> {
  if (ownAccountId === null) return;
  const eltern = zinsElternDesDarlehens(alsDarlehen(loan));
  if (!eltern) throw new DarlehenError("Für Zinsen zur Finanzierung von Anlagevermögen gibt es kein eigenes Konto.");
  const problem = await ownAccountAssignmentProblem(tx, ownAccountId, eltern, current);
  if (problem) throw new DarlehenError(problem);
}

export async function createLoan(actor: string, input: z.input<typeof loanSchema>): Promise<string> {
  const data = loanSchema.parse(input);
  if (data.openingBalance > 0 && !data.openingDate) throw new DarlehenError("Zur Restschuld gehört der Stichtag.");
  if (data.openingBalance === 0 && data.openingDate) throw new DarlehenError("Ein Stichtag gehört nur zu einer Restschuld.");
  return withActor(actor, async (tx) => {
    await loadCostCenterCodes(tx, { kost1Id: data.defaultKost1Id, kost2Id: data.defaultKost2Id });
    await zinskontoPruefen(tx, data, data.interestOwnAccountId ?? null);
    const [row] = await tx.insert(schema.loans).values(data).returning({ id: schema.loans.id });
    return row!.id;
  });
}

/** Kostenstellen (#3672) und eigenes Zinskonto (#3593) für künftige Buchungen ändern; was inzwischen archiviert ist, darf stehen bleiben */
export async function updateLoanDefaults(actor: string, input: z.infer<typeof loanDefaultsSchema>): Promise<void> {
  const { id, defaultKost1Id, defaultKost2Id, interestOwnAccountId } = loanDefaultsSchema.parse(input);
  await withActor(actor, async (tx) => {
    const [loan] = await tx.select().from(schema.loans).where(eq(schema.loans.id, id)).for("update");
    if (!loan) throw new DarlehenError("Darlehen nicht gefunden.");
    const previous = { kost1Id: loan.defaultKost1Id, kost2Id: loan.defaultKost2Id };
    await loadCostCenterCodes(tx, { kost1Id: defaultKost1Id, kost2Id: defaultKost2Id }, { previous });
    await zinskontoPruefen(tx, loan, interestOwnAccountId, loan.interestOwnAccountId);
    await tx.update(schema.loans).set({ defaultKost1Id, defaultKost2Id, interestOwnAccountId }).where(eq(schema.loans.id, id));
  });
}

/**
 * Zugeordnete Zahlungen, die älteste zuerst: Umsatz, Buchungstag, Teil und Betrag mit dem Vorzeichen des Umsatzes; ohne
 * `loanId` die aller Darlehen. Der Buchungstag, nicht der Wirktag einer Wiederzuordnung: Der Rhythmus der Raten ist der der
 * Abbuchungen. Aufgehobene Zuordnungen und ihre Gegenzeilen zählen nicht.
 */
export async function zugeordneteZahlungen(q: Db | Tx, loanId?: string) {
  const rows = await q.execute<{ loan_id: string; umsatz: string; loan_part: DarlehenTeil; amount: number; datum: string }>(sql`
    select a.loan_id, t.id as umsatz, a.loan_part, a.amount, t.booking_date::text as datum
    from allocations a join bank_transactions t on t.id = a.transaction_id
    where a.kind = 'darlehen' and a.reverses_id is null and not exists (select 1 from allocations r where r.reverses_id = a.id)
      ${loanId === undefined ? sql`` : sql`and a.loan_id = ${loanId}`}
    order by t.booking_date, a.created_at`);
  return [...rows].map((r) => ({ loanId: r.loan_id, umsatz: r.umsatz, datum: r.datum, teil: r.loan_part, betrag: Number(r.amount) }));
}

/** Darlehen mit Bestand und den zugeordneten Zahlungen für die Liquiditätsvorschau (#1381) */
export async function darlehenZahlungen(q: Db | Tx = db) {
  const loans = await listLoans(q);
  const zahlungen = await zugeordneteZahlungen(q);
  return loans.map((l) => ({
    id: l.id,
    name: l.name,
    bestand: l.balance,
    zahlungen: zahlungen.filter((z) => z.loanId === l.id).map(({ datum, teil, betrag }) => ({ datum, teil, betrag })),
  }));
}

/** Buchung eines Teils eines Bankumsatzes zu einem Darlehen; sperrt das Darlehen, damit zwei Tilgungen es nicht überziehen */
export async function darlehenBuchung(
  tx: Tx,
  kontenrahmen: Kontenrahmen,
  bank: { counterpartyName: string; bookingDate: string },
  loanId: string,
  teil: DarlehenTeil,
  amount: Cents,
  wahl: CostCenterAssignment = {},
): Promise<{ lines: PostingLine[]; description: string; target: { loanId: string; loanPart: DarlehenTeil } }> {
  const [loan] = await tx.select().from(schema.loans).where(eq(schema.loans.id, loanId)).for("update");
  if (!loan) throw new DarlehenError("Darlehen nicht gefunden.");
  const stichtag = darlehenStichtagFehler(teil, bank.bookingDate, loan.openingDate);
  if (stichtag) throw new DarlehenError(stichtag);
  // Eine Tilgung darf den Bestand an keinem Tag ab dem eigenen übersteigen; eine spätere Auszahlung deckt sie nicht (#325).
  // Nach dem Tag der Zahlung: Eine heute richtig zugeordnete Auszahlung vom Januar deckt die Rate vom Februar
  const tief = darlehenTiefstand(restschuld(loan), (await darlehenBewegungen([loan.id], tx, "zahlung")).get(loan.id)!, bank.bookingDate);
  const fehler = darlehenTeilFehler(teil, amount, tief.bestand, tief.tag);
  if (fehler) throw new DarlehenError(fehler);
  const zinskonto = teil === "zins" ? await eigenesZinskonto(tx, loan, kontenrahmen) : null;
  const kostenstellen = await darlehenKostenstellen(tx, loan, wahl);
  const bankkonto = ACCOUNTS[kontenrahmen].bank;
  return {
    lines: darlehenPosting(alsDarlehen(loan), teil, amount, kontenrahmen).map((line) =>
      line.account === bankkonto ? line : { ...line, ...kostenstellen, account: zinskonto ?? line.account },
    ),
    description: `${darlehenText(loan.name, teil)} · ${bank.counterpartyName || "Bankumsatz"}`,
    target: { loanId: loan.id, loanPart: teil },
  };
}

/** Nummer des eigenen Zinskontos, auch wenn es archiviert ist; null ohne eines und nach einem Wechsel des Kontenrahmens, der es nicht kennt */
async function eigenesZinskonto(tx: Tx, loan: typeof schema.loans.$inferSelect, kontenrahmen: Kontenrahmen): Promise<string | null> {
  const konto = loan.interestOwnAccountId ? await loadOwnAccount(tx, loan.interestOwnAccountId) : null;
  return konto?.kontenrahmen === kontenrahmen ? konto.account : null;
}

/**
 * Kennungen für alle Zeilen außer dem Geldkonto (#3672): die Wahl beim Buchen, ohne Angabe die Vorgabe am Darlehen; `null`
 * heißt ohne Kostenstelle. Eine archivierte Vorgabe zählt nicht. Gesperrt wird nur die Wahl; die Vorgabe wird wie die des
 * Bankkontos nur gelesen, sonst käme in einer Aufteilung eine Sperre nach dem ersten Journaleintrag (allocation.ts).
 */
async function darlehenKostenstellen(tx: Tx, loan: typeof schema.loans.$inferSelect, wahl: CostCenterAssignment): Promise<CostCenterCodes> {
  const gewaehlt = await loadCostCenterCodes(tx, wahl);
  const stellen = await listCostCenters(tx);
  const vorgabe = (id: string | null) => stellen.find((k) => k.id === id && !k.archivedAt)?.code ?? null;
  return {
    kost1: wahl.kost1Id === undefined ? vorgabe(loan.defaultKost1Id) : gewaehlt.kost1,
    kost2: wahl.kost2Id === undefined ? vorgabe(loan.defaultKost2Id) : gewaehlt.kost2,
  };
}

/**
 * Vor dem Aufheben von Zuordnungen am Tag `tag`: Ohne eine Auszahlung dürfen die Tilgungen den Bestand von da an nicht
 * übersteigen, sonst stünde das Darlehen im Minus, obwohl beim Buchen jede Tilgung auf den Bestand begrenzt ist. Erst die
 * Tilgungen aufheben. Vor dem Tag ändert die Aufhebung nichts. Wie beim Buchen zählt jede Zahlung an ihrem Tag, auch eine
 * später umgehängte.
 */
export async function darlehenAufhebenPruefen(
  tx: Tx,
  parts: { loanId: string | null; loanPart: DarlehenTeil | null; amount: Cents }[],
  tag: string,
): Promise<void> {
  const wirkung = new Map<string, Cents>();
  for (const p of parts) {
    if (p.loanId && (p.loanPart === "auszahlung" || p.loanPart === "tilgung")) wirkung.set(p.loanId, (wirkung.get(p.loanId) ?? 0) - p.amount);
  }
  if (wirkung.size === 0) return;
  const ids = [...wirkung.keys()];
  const loans = await tx.select().from(schema.loans).where(inArray(schema.loans.id, ids)).for("update");
  const bewegt = await darlehenBewegungen(ids, tx, "zahlung");
  for (const loan of loans) {
    const aenderung = wirkung.get(loan.id)!;
    if (aenderung < 0 && darlehenTiefstand(restschuld(loan), bewegt.get(loan.id)!, tag).bestand + aenderung < 0) {
      throw new DarlehenError(`Ohne diese Auszahlung wären die Tilgungen von „${loan.name}“ höher als der Bestand; hebe zuerst die Tilgungen auf.`);
    }
  }
}
