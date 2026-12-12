// Saldo ohne Kontostand der Bank: beim Zahlungsdienstleister (#2503) und beim Bankkonto ohne Salden im Auszug (#2735)
// Anfangsbestand plus Umsätze danach

import { addDays, type Cents } from "@haben/core";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import { bankDuplicateConfirmedSql } from "../../db/bank-open.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { today } from "../../today.ts";
import { BankError } from "./bank-error.ts";

export interface DienstleisterSaldo {
  saldo: Cents;
  /** Jüngster Anfangsbestand des Kontos, aus dem Umzug (sevDesk) oder von Hand; null ohne */
  anfangsbestand: { betrag: Cents; stichtag: string } | null;
  /** Ohne Anfangsbestand: Tag des ersten gezählten Umsatzes, denn der Saldo ist nur die Summe seitdem; sonst null */
  seit: string | null;
}

/**
 * Dienstleister nennen beim Import keinen Kontostand. Haben zählt die Umsätze ohne bestätigte Dubletten, mit Anfangsbestand
 * erst die nach dem Stichtag: Der Bestand gilt wie beim Umzug aus sevDesk am Ende des Stichtags (archiv/bank-anfangsbestand.ts).
 */
export async function dienstleisterSaldo(bankAccountId: string): Promise<DienstleisterSaldo> {
  const o = schema.bankOpeningBalances;
  const t = schema.bankTransactions;
  const [anfang] = await db
    .select({ betrag: o.amount, stichtag: o.cutoff })
    .from(o)
    .where(eq(o.bankAccountId, bankAccountId))
    .orderBy(desc(o.createdAt))
    .limit(1);
  const [umsaetze] = await db
    .select({ summe: sql<string>`coalesce(sum(${t.amount}), 0)`, seit: sql<string | null>`min(${t.bookingDate})::text` })
    .from(t)
    .where(and(eq(t.bankAccountId, bankAccountId), sql`not ${bankDuplicateConfirmedSql}`, anfang ? sql`${t.bookingDate} > ${anfang.stichtag}` : undefined));
  return {
    saldo: (anfang?.betrag ?? 0) + Number(umsaetze?.summe ?? 0),
    anfangsbestand: anfang ?? null,
    seit: anfang ? null : (umsaetze?.seit ?? null),
  };
}

/**
 * Ein Anfangsbestand gilt, wo kein Auszug den Kontostand nennt: beim Dienstleister und beim Bankkonto ohne Auszug mit
 * Salden (Umsätze von Hand, CSV ohne Salden). Mit Salden gilt der Endsaldo der Bank; ein Privatkonto zeigt keinen Stand.
 */
export async function anfangsbestandMoeglich(q: Db | Tx, konto: { id: string; purpose: string }): Promise<boolean> {
  if (konto.purpose === "zahlungsdienstleister") return true;
  if (konto.purpose === "privat") return false;
  const bi = schema.bankImports;
  const [mitSalden] = await q
    .select({ id: bi.id })
    .from(bi)
    .where(and(eq(bi.bankAccountId, konto.id), isNotNull(bi.closingBalance)))
    .limit(1);
  return !mitSalden;
}

/** Vorschlag für den Stichtag: der Tag vor dem ersten Umsatz, bis dahin ändert sich der Stand nicht */
const stichtagVorschlag = (seit: string | null) => (seit ? addDays(seit, -1) : null);

/**
 * Saldo, Anfangsbestand und Vorschlag für die Liste der Konten. Ein Bankkonto ohne Anfangsbestand bleibt ohne Saldo:
 * Die Summe seiner Umsätze war nie sein Kontostand, anders als beim Dienstleister steht sie deshalb nicht da.
 */
export async function saldoAngaben(konto: { id: string; purpose: string }) {
  if (!(await anfangsbestandMoeglich(db, konto))) {
    return { providerBalance: null, providerOpening: null, providerBalanceSince: null, anfangsbestandMoeglich: false, stichtagVorschlag: null };
  }
  const { saldo, anfangsbestand, seit } = await dienstleisterSaldo(konto.id);
  const dienstleister = konto.purpose === "zahlungsdienstleister";
  return {
    providerBalance: dienstleister || anfangsbestand ? saldo : null,
    providerOpening: anfangsbestand,
    /** Nur beim Dienstleister: Ohne Anfangsbestand ist der Saldo nur die Summe der Umsätze seit diesem Tag */
    providerBalanceSince: dienstleister ? seit : null,
    anfangsbestandMoeglich: true,
    stichtagVorschlag: stichtagVorschlag(seit),
  };
}

export const anfangsbestandSchema = z.object({
  stichtag: z.iso.date("Stichtag ist kein gültiges Datum."),
  /** Cent, auch negativ */
  betrag: z.number().int().refine(Number.isSafeInteger, "Betrag ist ungültig."),
});

/**
 * Anfangsbestand von Hand, in der Transaktion von „Name und Zweck“. Die Tabelle nimmt nur Nachträge
 * an, der jüngste gilt; ein unveränderter Stand legt keine Zeile an. Keine Buchung: Bei GmbH und UG bleibt die Eröffnung
 * eine eigene Buchung.
 */
export async function anfangsbestandEintragen(tx: Tx, actor: string, bankAccountId: string, data: z.output<typeof anfangsbestandSchema>): Promise<void> {
  if (data.stichtag > today()) throw new BankError("Der Stichtag liegt in der Zukunft.");
  const o = schema.bankOpeningBalances;
  const [bisher] = await tx
    .select({ betrag: o.amount, stichtag: o.cutoff })
    .from(o)
    .where(eq(o.bankAccountId, bankAccountId))
    .orderBy(desc(o.createdAt))
    .limit(1);
  if (bisher?.betrag === data.betrag && bisher.stichtag === data.stichtag) return;
  await tx.insert(o).values({ bankAccountId, cutoff: data.stichtag, amount: data.betrag, kind: "set", source: "eingabe", decidedBy: actor });
}
