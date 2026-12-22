import {
  mapSevCorrections,
  mapSevPaymentLogs,
  mapSevPaymentState,
  mapSevStatusPayments,
  sameSevPaymentState,
  sevHistoryItems,
  SevdeskApiError,
  type SevCheckAccountTransactionLog,
  type SevCreditNote,
  type SevdeskClient,
  type SevHistoryItem,
  type SevInvoice,
  type SevVoucher,
} from "@haben/import";
import { eq, inArray, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { ohneJit } from "../../db/ohne-jit.ts";
import type { LexofficeImportProgress } from "../../db/schema.ts";
import { progressMessage } from "./umzug-gemeinsam.ts";
import {
  effectiveAmount,
  effectiveDirection,
  effectivePayment,
  effectivePaymentFields,
  effectivePaymentIds,
  effectiveStatus,
  paymentHistoryIssue,
  paymentStateAt,
} from "../auswertungen/index.ts";

/*
 * Einzelzahlungen aus sevDesk (#343): CheckAccountTransactionLog ordnet einen Bankumsatz mit Betrag einem Beleg zu,
 * bei geteilten Umsätzen je Beleg einzeln. Dazu der Statusverlauf (Zahlungen ohne Bankumsatz) und die Korrekturen
 * (Skonto, Sonstiges, Mahngebühr, Kursschwankung) aus #3629. Nur lesend; die Archivkopie bleibt unverändert. Neue
 * Zuordnungen kommen als eigene Zeilen hinzu, so werden auch früher übernommene, verdichtete Belege repariert. Ob die
 * Zahlungen den Zahlungsstand ergeben, prüft paymentHistoryIssue; sonst bleibt die Sperre. Führt sevDesk einen Beleg
 * inzwischen anders als beim letzten Abruf, kommt sein neuer Stand als Nachtrag in legacy_payment_states (#2645).
 */

const LABELS: Record<SevHistoryItem["kind"], string> = {
  payment: "ohne Bankumsatz",
  O: "Korrektur: Sonstiges",
  CB: "Korrektur: Skonto",
  OF: "Korrektur: Mahngebühr",
  CF: "Korrektur: Kursschwankung",
};

/** Belegliste dieses Abrufs: was sevDesk je Beleg ("invoice/1") jetzt nennt */
export interface SevdeskListing {
  /** Zeitpunkt der Liste, bei einer Sicherung aus der Web-Oberfläche ihr Beginn */
  asOf: Date;
  /** Eine Sicherung kann älter sein als der Stand, den Haben schon hat */
  backup: boolean;
  raw: ReadonlyMap<string, SevInvoice | SevCreditNote | SevVoucher>;
}

type Row = typeof schema.legacyVoucherPayments.$inferInsert;

async function archivedVouchers(listing: SevdeskListing) {
  // Ausdrücke über alle sevDesk-Belege: mit JIT dauerte schon das Kompilieren Sekunden (ohne-jit.ts)
  const vouchers = await ohneJit((tx) =>
    tx
      .select({
        id: schema.lexofficeVouchers.id,
        lexofficeId: schema.lexofficeVouchers.lexofficeId,
        source: schema.lexofficeVouchers.source,
        // Richtung des Geldes zur Laufzeit: Frühere Abrufe haben Belege mit creditDebit C als Einnahme gespeichert (#472)
        direction: effectiveDirection("lexoffice_vouchers"),
        gross: effectiveAmount("lexoffice_vouchers", "gross"),
        archivedGross: schema.lexofficeVouchers.gross,
        status: effectiveStatus("lexoffice_vouchers"),
        createdAt: schema.lexofficeVouchers.createdAt,
        payment: effectivePayment("lexoffice_vouchers"),
        paymentFields: effectivePaymentFields("lexoffice_vouchers"),
        stateAt: paymentStateAt("lexoffice_vouchers"),
        backupAt: sql<string | null>`${schema.lexofficeImports.progress}->'sevdeskWeb'->>'erstellt'`,
      })
      .from(schema.lexofficeVouchers)
      .innerJoin(schema.lexofficeImports, eq(schema.lexofficeImports.id, schema.lexofficeVouchers.importId))
      .where(eq(schema.lexofficeVouchers.source, "sevdesk")),
  );
  return vouchers.map(({ paymentFields, backupAt, ...v }) => {
    const knownAt = v.stateAt ?? (backupAt ? new Date(backupAt) : v.createdAt);
    // Eine ältere Sicherung sagt nichts über den Stand danach
    const listed = listing.backup && listing.asOf < knownAt ? undefined : listing.raw.get(v.lexofficeId);
    return { ...v, listed, changed: listed !== undefined && !sameSevPaymentState(listed, paymentFields) };
  });
}

type Voucher = Awaited<ReturnType<typeof archivedVouchers>>[number];

/** Alle Zuordnungen, Statusverläufe und Korrekturen aus sevDesk, je Beleg als Zeilen für legacy_voucher_payments */
async function fetchPaymentRows(client: SevdeskClient, importId: string) {
  const logs: SevCheckAccountTransactionLog[] = [];
  for await (const log of client.checkAccountTransactionLogs()) logs.push(log);
  const accounts = new Map<string, string | null>();
  for await (const account of client.checkAccounts()) accounts.set(String(account.id), account.name ?? null);
  const [corrections, invoice, voucher, creditNote] = await Promise.all([
    optional(client.accountingCorrections()),
    optional(client.statusLogs("Invoice")),
    optional(client.statusLogs("Voucher")),
    optional(client.statusLogs("CreditNote")),
  ]);
  const raw = new Map(logs.map((l) => [String(l.id), l]));
  const bank = mapSevPaymentLogs(logs);
  const correctionsByVoucher = mapSevCorrections(corrections);
  /** Aufhebungen nach `at` gelten noch nicht: Für die Archivkopie zählt ihr Abruf, für einen Nachtrag die neue Belegliste */
  return (at: (voucherKey: string) => Date | undefined) => {
    const status = mapSevStatusPayments({ invoice, voucher, creditNote }, (key) => at(key)?.toISOString() ?? null);
    return (v: Voucher): Row[] => {
      const items = bank.get(v.lexofficeId) ?? [];
      const base = { voucherId: v.id, importId, source: "sevdesk" as const };
      const extra = sevHistoryItems({
        income: v.direction === "einnahme",
        gross: v.gross,
        bank: items,
        status: status.get(v.lexofficeId) ?? [],
        corrections: correctionsByVoucher.get(v.lexofficeId) ?? [],
      });
      return [
        ...items.map((i) => ({
          ...base,
          externalId: i.sourceId,
          transactionId: i.transactionId,
          accountId: i.accountId,
          accountName: i.accountId ? (accounts.get(i.accountId) ?? null) : null,
          date: i.date,
          amount: i.amount,
          raw: raw.get(i.sourceId) as Record<string, unknown>,
        })),
        ...extra.map((i) => ({ ...base, externalId: i.sourceId, accountName: LABELS[i.kind], date: i.date, amount: i.amount, raw: i.raw })),
      ];
    };
  };
}

/** Bis `at` in sevDesk eingetragen; ohne `create` gilt die Zeile immer, wie in effectivePayment */
const enteredBy = (at: Date) => (row: Row) => !(typeof row.raw.create === "string" && Date.parse(row.raw.create) > at.getTime());

const storeRows = (tx: Tx, rows: Row[]) =>
  rows.length === 0
    ? null
    : tx
        .insert(schema.legacyVoucherPayments)
        .values(rows)
        .onConflictDoNothing({ target: [schema.legacyVoucherPayments.source, schema.legacyVoucherPayments.externalId] });

/** Zahlungsstand, wie ihn Haben nach dem Speichern der Zahlungen zur Archivkopie führt: Sie können den Beleg schon klären */
async function currentPayments(ids: string[]) {
  const v = schema.lexofficeVouchers;
  const rows = await ohneJit((tx) =>
    tx
      .select({ id: v.id, payment: effectivePayment("lexoffice_vouchers"), paymentIds: effectivePaymentIds("lexoffice_vouchers") })
      .from(v)
      .where(inArray(v.id, ids)),
  );
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Nachträge zum Zahlungsstand (#2645) samt ihren Zahlungen: für jeden Beleg, den sevDesk jetzt anders führt als Haben, und für
 * jeden weiter unklaren, zu dem sevDesk jetzt andere Zuordnungen nennt, etwa nach einem gescheiterten Abruf. Ob die Zuordnungen
 * den Stand ergeben, prüft wie bei der Archivkopie erst paymentHistoryIssue; ohne sie (`rowsNow` null) bleibt der Beleg gesperrt.
 */
async function addPaymentStates(actor: string, importId: string, asOf: Date, vouchers: Voucher[], rowsNow: ((v: Voucher) => Row[]) | null) {
  const listed = vouchers.filter((v) => v.listed);
  if (listed.length === 0) return;
  const current = await currentPayments(listed.map((v) => v.id));
  const states = listed.flatMap((v) => {
    const rows = (rowsNow?.(v) ?? []).filter(enteredBy(asOf));
    const paymentIds = rows.map((r) => r.externalId);
    const { payment, paymentIds: counted } = current.get(v.id)!;
    const otherPayments = paymentIds.length !== counted.length || paymentIds.some((id) => !counted.includes(id));
    if (!v.changed && !(rowsNow && otherPayments && paymentHistoryIssue({ ...v, payment }))) return [];
    const state = { voucherId: v.id, importId, asOf, ...mapSevPaymentState(v.listed!, v.archivedGross), paymentIds, raw: v.listed as Record<string, unknown> };
    return [{ rows, state }];
  });
  if (states.length === 0) return;
  await withActor(actor, async (tx) => {
    await storeRows(
      tx,
      states.flatMap((s) => s.rows),
    );
    await tx.insert(schema.legacyPaymentStates).values(states.map((s) => s.state));
  });
}

export async function importSevdeskPayments(
  actor: string,
  importId: string,
  client: SevdeskClient,
  progress: LexofficeImportProgress,
  signal: AbortSignal,
  listing: SevdeskListing,
): Promise<void> {
  // Alle Logs kosten viele Seiten; nur abrufen, wenn noch eine Zahlungshistorie offen ist oder sevDesk einen Beleg jetzt anders
  // führt. Auch Stornopaare: Sie gelten nur als storniert, solange keine Zahlung zu ihnen bekannt ist.
  const pending = (await archivedVouchers(listing)).filter(
    (v) => v.changed || v.payment?.history === "storno" || paymentHistoryIssue(v) || (v.payment && v.payment.status !== "balanced"),
  );
  if (pending.length === 0) return;
  const paymentRows = await storeArchivedPayments(actor, importId, client, pending).catch((error: unknown) => {
    if (signal.aborted || (error instanceof SevdeskApiError && (error.status === 401 || error.status === 403))) throw error;
    // Ohne den Endpunkt bleibt die Sperre wie bisher bestehen; das ist kein Fehler des Abrufs
    if (!(error instanceof SevdeskApiError && error.status === 404))
      progress.failed.push({ lexofficeId: "payments", number: "Einzelzahlungen", message: `Einzelzahlungen nicht abgerufen: ${progressMessage(error)}` });
    return null;
  });
  await addPaymentStates(actor, importId, listing.asOf, pending, paymentRows?.(() => listing.asOf) ?? null);
}

/** Holt alle Zahlungen und speichert die zu Belegen, für die noch die Archivkopie gilt */
async function storeArchivedPayments(actor: string, importId: string, client: SevdeskClient, vouchers: Voucher[]) {
  const paymentRows = await fetchPaymentRows(client, importId);
  const createdAt = new Map(vouchers.map((v) => [v.lexofficeId, v.createdAt]));
  const rows = vouchers.filter((v) => !v.changed && !v.stateAt).flatMap(paymentRows((key) => createdAt.get(key)));
  if (rows.length > 0) await withActor(actor, async (tx) => storeRows(tx, rows));
  return paymentRows;
}

/** Korrekturen und Statusverläufe stehen nicht in der OpenAPI; ohne sie (404) bleibt es bei den Bankzuordnungen */
async function optional<T>(items: AsyncGenerator<T>): Promise<T[]> {
  const out: T[] = [];
  try {
    for await (const item of items) out.push(item);
  } catch (error) {
    if (error instanceof SevdeskApiError && error.status === 404) return [];
    throw error;
  }
  return out;
}
