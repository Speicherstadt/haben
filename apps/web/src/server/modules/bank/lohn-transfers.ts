import { isEwrIban, isValidIban, LOHN_KONTEN, monatsname, type Cents } from "@haben/core";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "../../db/index.ts";
import { lohnAuszahlungen, lohnverbindlichkeitSaldo, type LohnAuszahlung } from "../lohn/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { BankError } from "./bank-error.ts";
import { auftraggeber, newId, schreibeUeberweisungsdatei } from "./sepa-transfers.ts";

/*
 * SEPA-Datei aus festgeschriebenen Lohnabrechnungen (#2889), auf der pain.001-Datei der Belege. Haben bucht dabei nichts:
 * Bezahlt wird über den Bankabgleich („Lohn/Gehalt an Mitarbeiter“).
 */

export interface LohnZahlung extends LohnAuszahlung {
  /** Warum die Abrechnung nicht in die Datei kann: IBAN fehlt oder ist ungültig */
  problem: string | null;
  warning: string | null;
  /** Früher erzeugte Dateien für diese Person und diesen Monat, auch zu einer seither stornierten Abrechnung */
  ueberweisungen: { transferId: string; createdAt: Date; executionDate: string; amount: Cents }[];
  /** Buchungstag, wenn ein Kontoauszug die Abbuchung einer dieser Überweisungen nennt */
  abgebucht: string | null;
}

function ibanProblem(iban: string): string | null {
  if (iban === "") return "IBAN fehlt: beim Mitarbeiter eintragen";
  if (!isValidIban(iban)) return `IBAN ${iban} ist ungültig: beim Mitarbeiter berichtigen`;
  return isEwrIban(iban) ? null : `IBAN ${iban} liegt außerhalb des EWR: bitte direkt im Online-Banking überweisen`;
}

/** Überweisungen des Monats je Mitarbeiter, neueste zuerst, und der Tag, an dem eine davon abgebucht wurde */
async function fruehereUeberweisungen(year: number, month: number) {
  const rows = await db
    .select({
      employeeId: schema.payslips.employeeId,
      endToEndId: schema.sepaPayslipItems.endToEndId,
      amount: schema.sepaPayslipItems.amount,
      transferId: schema.sepaTransfers.id,
      createdAt: schema.sepaTransfers.createdAt,
      executionDate: schema.sepaTransfers.executionDate,
    })
    .from(schema.sepaPayslipItems)
    .innerJoin(schema.sepaTransfers, eq(schema.sepaTransfers.id, schema.sepaPayslipItems.transferId))
    .innerJoin(schema.payslips, eq(schema.payslips.id, schema.sepaPayslipItems.payslipId))
    .where(and(eq(schema.payslips.year, year), eq(schema.payslips.month, month)))
    .orderBy(desc(schema.sepaTransfers.createdAt));
  const abbuchungen = rows.length
    ? await db
        .select({ endToEndId: schema.bankTransactions.endToEndId, bookingDate: schema.bankTransactions.bookingDate })
        .from(schema.bankTransactions)
        .where(
          and(
            inArray(
              schema.bankTransactions.endToEndId,
              rows.map((r) => r.endToEndId),
            ),
            lt(schema.bankTransactions.amount, 0),
          ),
        )
    : [];
  return (employeeId: string) => {
    const eigene = rows.filter((r) => r.employeeId === employeeId);
    return {
      ueberweisungen: eigene.map(({ transferId, createdAt, executionDate, amount }) => ({ transferId, createdAt, executionDate, amount })),
      abgebucht: abbuchungen.find((a) => eigene.some((r) => r.endToEndId === a.endToEndId))?.bookingDate ?? null,
    };
  };
}

/**
 * Lohnabrechnungen eines Monats zum Überweisen. `nurNochOffen`: Saldo der Lohnverbindlichkeiten, wenn er unter der Summe
 * der gebuchten Abrechnungen liegt, etwa weil ohne Datei schon bezahlt wurde; sonst null.
 */
export async function lohnZahlungen(year: number, month: number): Promise<{ abrechnungen: LohnZahlung[]; nurNochOffen: Cents | null }> {
  const [auszahlungen, frueher, company] = await Promise.all([lohnAuszahlungen(year, month), fruehereUeberweisungen(year, month), loadCompany()]);
  const abrechnungen = auszahlungen.map((a) => ({
    ...a,
    problem: ibanProblem(a.iban),
    warning: a.ibanGeaendert ? "IBAN seit der Abrechnung geändert: prüfe, ob sie von der Person stammt" : null,
    ...frueher(a.employeeId),
  }));
  const gebucht = abrechnungen.filter((a) => a.gebucht).reduce((sum, a) => sum + a.amount, 0);
  if (gebucht === 0) return { abrechnungen, nurNochOffen: null };
  const saldo = await lohnverbindlichkeitSaldo(db, LOHN_KONTEN[company.kontenrahmen].verbLohn, company.kontenrahmen);
  return { abrechnungen, nurNochOffen: saldo < gebucht ? Math.max(saldo, 0) : null };
}

export const lohnTransferSchema = z.object({
  bankAccountId: z.uuid(),
  executionDate: z.iso.date(),
  payslipIds: z
    .array(z.uuid())
    .min(1, "Keine Abrechnung ausgewählt")
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, "Eine Abrechnung ist doppelt ausgewählt"),
});

export type LohnTransferInput = z.infer<typeof lohnTransferSchema>;

/** Erzeugt die pain.001-Datei für die gewählten Abrechnungen und hält sie fest (sepa_transfers, sepa_payslip_items) */
export async function createLohnTransfer(actor: string, input: LohnTransferInput, now = new Date()): Promise<{ id: string; filename: string }> {
  const auftrag = await auftraggeber(input.bankAccountId, input.executionDate, now);
  const rows = await db
    .select({ id: schema.payslips.id, year: schema.payslips.year, month: schema.payslips.month })
    .from(schema.payslips)
    .where(inArray(schema.payslips.id, input.payslipIds));
  const monate = new Map(rows.map((r) => [`${r.year}-${r.month}`, r]));
  const offen = new Map<string, LohnAuszahlung>();
  for (const { year, month } of monate.values()) for (const a of await lohnAuszahlungen(year, month)) offen.set(a.payslipId, a);

  const problems: string[] = [];
  const planned = input.payslipIds.flatMap((payslipId) => {
    const a = offen.get(payslipId);
    if (!a) {
      problems.push("Eine gewählte Abrechnung ist nicht mehr auszuzahlen.");
      return [];
    }
    const problem = ibanProblem(a.iban);
    if (problem) {
      problems.push(`${a.name}: ${problem}`);
      return [];
    }
    const remittance = `Lohn ${monatsname(a.year, a.month)}`;
    return [{ payslipId, transaction: { endToEndId: newId(), amount: a.amount, creditor: { name: a.name, iban: a.iban }, remittance } }];
  });
  if (problems.length > 0) throw new BankError(problems.join(" "));

  return schreibeUeberweisungsdatei(
    actor,
    auftrag,
    planned.map((p) => p.transaction),
    now,
    (tx, transferId) =>
      tx.insert(schema.sepaPayslipItems).values(
        planned.map(({ payslipId, transaction }) => ({
          transferId,
          payslipId,
          endToEndId: transaction.endToEndId,
          amount: transaction.amount,
          creditorName: transaction.creditor.name,
          creditorIban: transaction.creditor.iban,
          remittance: transaction.remittance,
        })),
      ),
  );
}
