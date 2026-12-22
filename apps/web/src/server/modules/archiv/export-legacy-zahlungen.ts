import { asc, between, eq, sql } from "drizzle-orm";
import { LEGACY_SOURCE } from "../../../lib/altbestand.ts";
import { db, schema } from "../../db/index.ts";
import { expenseCreditNote } from "../auswertungen/index.ts";
import { csv, money } from "./csv.ts";
import type { ArchiveFile } from "./export-zip.ts";
import { yearEnd, yearStart } from "./jahr.ts";

/** Einzelzahlungen nach Zahlungsdatum, also im Jahr des Geldflusses; der Beleg kann in einem anderen Jahr liegen */
export async function paymentsFile(year: number): Promise<ArchiveFile | null> {
  const payments = await db
    .select({ payment: schema.legacyVoucherPayments, number: schema.lexofficeVouchers.number, voucher: schema.lexofficeVouchers.lexofficeId })
    .from(schema.legacyVoucherPayments)
    .innerJoin(schema.lexofficeVouchers, eq(schema.lexofficeVouchers.id, schema.legacyVoucherPayments.voucherId))
    .where(between(schema.legacyVoucherPayments.date, yearStart(year), yearEnd(year)))
    .orderBy(asc(schema.legacyVoucherPayments.date), asc(schema.lexofficeVouchers.number), asc(schema.legacyVoucherPayments.externalId));
  if (payments.length === 0) return null;
  return {
    path: "lexoffice/zahlungen.csv",
    content: csv(
      ["Datum", "Belegnummer", "Betrag", "Konto", "Konto-ID", "Umsatz-ID", "Zuordnungs-ID", "Beleg-ID der Quelle", "Quelle", "Abgerufen am"],
      payments.map(({ payment: p, number, voucher }) => [
        p.date,
        number,
        money(p.amount),
        p.accountName ?? "",
        p.accountId ?? "",
        p.transactionId ?? "",
        p.externalId,
        voucher,
        LEGACY_SOURCE[p.source].name,
        p.createdAt.toISOString(),
      ]),
    ),
    compress: true,
  };
}

/** Nachgetragene Zahlungsstände zu Belegen des Jahres (#2645); belege.csv nennt den jüngsten */
export async function paymentStatesFile(year: number): Promise<ArchiveFile | null> {
  const s = schema.legacyPaymentStates;
  const v = schema.lexofficeVouchers;
  const states = await db
    // Vorzeichen wie die Beträge in belege.csv: Eine Honorar- oder Provisionsgutschrift ist eine Ausgabe (sevdesk-richtung.ts)
    .select({
      state: s,
      number: v.number,
      voucher: v.lexofficeId,
      sign: sql<number>`case when ${sql.raw(expenseCreditNote("lexoffice_vouchers"))} then -1 else 1 end`,
    })
    .from(s)
    .innerJoin(v, eq(v.id, s.voucherId))
    .where(between(v.date, yearStart(year), yearEnd(year)))
    .orderBy(asc(s.createdAt), asc(v.number), asc(s.id));
  if (states.length === 0) return null;
  return {
    path: "lexoffice/zahlungsstand.csv",
    content: csv(
      ["Stand vom", "Belegnummer", "Beleg-ID der Quelle", "Status", "Offen", "Bezahlt am", "Zuordnungs-IDs", "Abruf", "Abgerufen am"],
      states.map(({ state, number, voucher, sign }) => [
        state.asOf.toISOString(),
        number,
        voucher,
        state.status,
        money(sign * state.payment.openAmount + 0),
        state.payment.paidDate ?? "",
        state.paymentIds.join(" "),
        state.importId,
        state.createdAt.toISOString(),
      ]),
    ),
    compress: true,
  };
}
