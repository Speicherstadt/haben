import {
  lexDate,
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
import { eq, sql } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Tx } from "../../db/index.ts";
import { ohneJit } from "../../db/ohne-jit.ts";
import { isDataException } from "../../errors.ts";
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
 * Zahlungen den Zahlungsstand ergeben, prüft paymentHistoryIssue; sonst bleibt die Sperre. Führt sevDesk einen Beleg oder
 * seine Zahlungen inzwischen anders als beim letzten Abruf, kommt der neue Stand als Nachtrag in legacy_payment_states (#2645).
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

/** Zahlungsstand, mit dem Haben gerade rechnet */
const CURRENT = {
  source: schema.lexofficeVouchers.source,
  gross: effectiveAmount("lexoffice_vouchers", "gross"),
  status: effectiveStatus("lexoffice_vouchers"),
  payment: effectivePayment("lexoffice_vouchers"),
};

/** Ergeben die gespeicherten Zahlungen den Stand? Ein Stornopaar gilt nur, solange keine Zahlung bekannt ist, und ist damit nicht belegt */
const isProven = (v: Parameters<typeof paymentHistoryIssue>[0]) => v.payment !== null && v.payment.history !== "storno" && !paymentHistoryIssue(v);

async function archivedVouchers(listing: SevdeskListing) {
  // Ausdrücke über alle sevDesk-Belege: mit JIT dauerte schon das Kompilieren Sekunden (ohne-jit.ts)
  const vouchers = await ohneJit((tx) =>
    tx
      .select({
        ...CURRENT,
        id: schema.lexofficeVouchers.id,
        importId: schema.lexofficeVouchers.importId,
        lexofficeId: schema.lexofficeVouchers.lexofficeId,
        number: schema.lexofficeVouchers.number,
        // Richtung des Geldes zur Laufzeit: Frühere Abrufe haben Belege mit creditDebit C als Einnahme gespeichert (#472)
        direction: effectiveDirection("lexoffice_vouchers"),
        archivedGross: schema.lexofficeVouchers.gross,
        archivedSumGross: sql<SevInvoice["sumGross"]>`${schema.lexofficeVouchers.raw}->'sumGross'`,
        createdAt: schema.lexofficeVouchers.createdAt,
        paymentFields: effectivePaymentFields("lexoffice_vouchers"),
        stateAt: paymentStateAt("lexoffice_vouchers"),
        backupAt: sql<string | null>`${schema.lexofficeImports.progress}->'sevdeskWeb'->>'erstellt'`,
      })
      .from(schema.lexofficeVouchers)
      .innerJoin(schema.lexofficeImports, eq(schema.lexofficeImports.id, schema.lexofficeVouchers.importId))
      .where(eq(schema.lexofficeVouchers.source, "sevdesk")),
  );
  return vouchers.map(({ paymentFields, backupAt, ...v }) => {
    // Der Zeitpunkt einer Sicherung liegt nie nach ihrem Import; frühere Versionen haben ihn ungeprüft gespeichert
    const knownAt = v.stateAt ?? (backupAt && Date.parse(backupAt) < v.createdAt.getTime() ? new Date(backupAt) : v.createdAt);
    // Eine ältere Sicherung sagt nichts über den Stand danach
    const outdated = listing.backup && listing.asOf < knownAt;
    const listed = outdated ? undefined : listing.raw.get(v.lexofficeId);
    return { ...v, outdated, listed, changed: listed !== undefined && !sameSevPaymentState(listed, paymentFields) };
  });
}

type Voucher = Awaited<ReturnType<typeof archivedVouchers>>[number];

/**
 * Alle Zuordnungen, Statusverläufe und Korrekturen aus sevDesk, je Beleg als Zeilen für legacy_voucher_payments; `missing` nennt
 * die Quellen (`objectName`), die sevDesk nicht herausgibt.
 */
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
  const missing = new Set(
    Object.entries({ AccountingCorrection: corrections, InvoiceLog: invoice, VoucherLog: voucher, CreditNoteLog: creditNote }).flatMap(([name, items]) =>
      items ? [] : name,
    ),
  );
  const raw = new Map(logs.map((l) => [String(l.id), l]));
  const bank = mapSevPaymentLogs(logs);
  const correctionsByVoucher = mapSevCorrections(corrections ?? []);
  /** Aufhebungen nach `at` gelten noch nicht: Für die Archivkopie zählt ihr Abruf, für einen Nachtrag die neue Belegliste */
  const rowsAt = (at: (voucherKey: string) => Date | undefined) => {
    const status = mapSevStatusPayments(
      { invoice: invoice ?? [], voucher: voucher ?? [], creditNote: creditNote ?? [] },
      (key) => at(key)?.toISOString() ?? null,
    );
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
  return { rowsAt, missing };
}

type Fetched = Awaited<ReturnType<typeof fetchPaymentRows>>;

/**
 * Bis `at` in sevDesk eingetragen, wie in effectivePayment: Ohne `create` gilt die Zeile immer. Ebenso, wenn es keinen
 * Zeitpunkt nennt; dann sperrt sie den Beleg. Einen Tag wie den 30. Februar läse Date.parse als 2. März.
 */
const enteredBy = (at: Date) => (row: Row) => {
  const { create } = row.raw;
  return !(typeof create === "string" && lexDate(create) && Date.parse(create) > at.getTime());
};

/** Zahlungen eines Belegs, dazu bei einem geänderten Stand der Nachtrag */
interface Entry {
  voucher: Voucher;
  rows: Row[];
  state?: typeof schema.legacyPaymentStates.$inferInsert;
}

/** Zeilen je Anweisung und Belege je Transaktion: PostgreSQL nimmt höchstens 65.534 Parameter je Anweisung */
const BLOCK = 500;
const blocks = <T>(items: T[]) => Array.from({ length: Math.ceil(items.length / BLOCK) }, (_, i) => items.slice(i * BLOCK, (i + 1) * BLOCK));

const storeBlock = (actor: string, entries: Entry[]) =>
  withActor(actor, async (tx) => {
    for (const rows of blocks(entries.flatMap((e) => e.rows))) await storeRows(tx, rows);
    const states = entries.flatMap((e) => e.state ?? []);
    if (states.length > 0) await tx.insert(schema.legacyPaymentStates).values(states);
  });

const storeRows = (tx: Tx, rows: Row[]) =>
  tx
    .insert(schema.legacyVoucherPayments)
    .values(rows)
    .onConflictDoNothing({ target: [schema.legacyVoucherPayments.source, schema.legacyVoucherPayments.externalId] });

/**
 * Speichert je Beleg Zahlungen und Nachtrag zusammen. Nimmt die Datenbank einen Wert aus sevDesk nicht an, wird der Block
 * halbiert, bis nur der Beleg übrig ist, an dem es liegt: Er steht dann unter den fehlgeschlagenen, die anderen sind gespeichert.
 * Gibt die Belege zurück, deren Zahlungen sich nicht speichern ließen.
 */
async function store(actor: string, entries: Entry[], progress: LexofficeImportProgress): Promise<Voucher[]> {
  const halves = async (block: Entry[]): Promise<Voucher[]> => {
    try {
      await storeBlock(actor, block);
      return [];
    } catch (error) {
      if (!isDataException(error)) throw error;
      if (block.length === 1) {
        const { voucher } = block[0]!;
        progress.failed.push({ lexofficeId: voucher.lexofficeId, number: voucher.number, message: `Zahlungen nicht gespeichert: ${progressMessage(error)}` });
        return [voucher];
      }
      const middle = Math.ceil(block.length / 2);
      return [...(await halves(block.slice(0, middle))), ...(await halves(block.slice(middle)))];
    }
  };
  const failed: Voucher[] = [];
  for (const block of blocks(entries)) failed.push(...(await halves(block)));
  return failed;
}

/** Was an Zahlungen zählt, unabhängig von ihrer Zuordnungs-ID: Tag, Betrag und Art der Korrektur; über 0 € floss nichts */
const paymentsKey = (rows: { date: string; amount: number; correction: unknown }[]) =>
  rows
    .filter((r) => r.amount !== 0)
    .map((r) => `${r.date}/${r.amount}/${String(r.correction ?? "")}`)
    .sort()
    .join(" ");

/** Gespeicherte Zahlungszeilen nach ihrer Kennung und je Beleg der Stand samt den Kennungen, mit denen Haben gerade rechnet */
async function storedPayments() {
  const p = schema.legacyVoucherPayments;
  const v = schema.lexofficeVouchers;
  const [rows, vouchers] = await Promise.all([
    db
      .select({
        externalId: p.externalId,
        voucherId: p.voucherId,
        date: p.date,
        amount: p.amount,
        correction: sql<string | null>`${p.raw}->>'correctionType'`,
        objectName: sql<string | null>`${p.raw}->>'objectName'`,
      })
      .from(p)
      .where(eq(p.source, "sevdesk")),
    ohneJit((tx) =>
      tx
        .select({ ...CURRENT, id: v.id, paymentIds: effectivePaymentIds("lexoffice_vouchers") })
        .from(v)
        .where(eq(v.source, "sevdesk")),
    ),
  ]);
  const byId = new Map(rows.map((r) => [r.externalId, r]));
  const current = vouchers.map((v) => ({
    id: v.id,
    proven: isProven(v),
    counted: v.paymentIds.flatMap((id) => byId.get(id) ?? []).filter((r) => r.voucherId === v.id),
  }));
  return { rows: byId, current: new Map(current.map((v) => [v.id, v])) };
}

type StoredRow = Awaited<ReturnType<typeof storedPayments>>["rows"] extends Map<string, infer R> ? R : never;

/**
 * Nennt sevDesk zu einem sonst unveränderten Beleg andere Zahlungen, als Haben zählt? `named` sind alle genannten, `rows` die bis
 * zur Belegliste eingetragenen. Was sevDesk nur gerade nicht sagt, ist keine Änderung: Gibt es eine Quelle nicht heraus, aus der
 * gezählte Zahlungen stammen, bleibt der Stand. Ebenso, wenn er mit einer Zahlung aufgeht, die während der Sicherung eingetragen wurde.
 */
function otherPayments(current: { proven: boolean; counted: StoredRow[] }, named: Row[], rows: Row[], missing: ReadonlySet<string>): boolean {
  if (current.counted.some((r) => r.objectName !== null && missing.has(r.objectName))) return false;
  const counted = paymentsKey(current.counted);
  const same = (r: Row[]) => paymentsKey(r.map((row) => ({ ...row, correction: row.raw.correctionType }))) === counted;
  return !same(rows) && !(current.proven && same(named));
}

/**
 * Nachträge zum Zahlungsstand (#2645): für jeden Beleg, den sevDesk jetzt anders führt als Haben oder zu dem es andere Zahlungen
 * nennt, etwa nach einem gescheiterten Abruf oder einer neu gebuchten Rate. Ob die Zahlungen den Stand ergeben, prüft wie bei der
 * Archivkopie erst paymentHistoryIssue; ohne sie (`fetched` null) bleibt der Beleg gesperrt.
 * Eine gespeicherte Zahlungszeile ändert sich nie: Nennt sevDesk zu ihrer Kennung jetzt einen anderen Tag, Betrag oder Beleg,
 * belegt sie den neuen Stand nicht.
 */
async function paymentStates(importId: string, asOf: Date, vouchers: Voucher[], fetched: Fetched | null): Promise<Entry[]> {
  const stored = await storedPayments();
  const rowsNow = fetched?.rowsAt(() => asOf);
  const valid = (row: Row) => {
    const known = stored.rows.get(row.externalId);
    return !known || (known.voucherId === row.voucherId && known.date === row.date && known.amount === row.amount);
  };
  return vouchers.flatMap((voucher): Entry[] => {
    if (!voucher.listed) return [];
    const named = (rowsNow?.(voucher) ?? []).filter(valid);
    const rows = named.filter(enteredBy(asOf));
    if (!voucher.changed && (!fetched || !otherPayments(stored.current.get(voucher.id)!, named, rows, fetched.missing))) return [];
    const { listed, id, archivedGross, archivedSumGross } = voucher;
    const state = { voucherId: id, importId, asOf, ...mapSevPaymentState(listed, archivedGross, archivedSumGross), raw: listed as Record<string, unknown> };
    return [{ voucher, rows, state: { ...state, paymentIds: rows.map((r) => r.externalId) } }];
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
  const vouchers = await archivedVouchers(listing);
  if (vouchers.length === 0) return;
  const fetched = await fetchPaymentRows(client, importId).catch((error: unknown) => {
    if (signal.aborted || (error instanceof SevdeskApiError && (error.status === 401 || error.status === 403))) throw error;
    // Ohne den Endpunkt bleibt die Sperre wie bisher bestehen; das ist kein Fehler des Abrufs
    if (!(error instanceof SevdeskApiError && error.status === 404))
      progress.failed.push({ lexofficeId: "payments", number: "Einzelzahlungen", message: `Einzelzahlungen nicht abgerufen: ${progressMessage(error)}` });
    return null;
  });
  const failed = fetched ? await storeArchivedPayments(actor, importId, vouchers, fetched, progress) : [];
  const states = await paymentStates(
    importId,
    listing.asOf,
    vouchers.filter((v) => !failed.includes(v)),
    fetched,
  );
  await store(actor, states, progress);
}

/**
 * Speichert die Zahlungen zu neuen Archivkopien und zu solchen, deren Stand noch nicht belegt ist: Aufhebungen nach deren Abruf
 * zählen für sie nicht. Eine belegte Kopie bekommt keine Zeilen dazu, eine weitere Zahlung würde sie wieder unklar machen.
 */
async function storeArchivedPayments(
  actor: string,
  importId: string,
  vouchers: Voucher[],
  fetched: Fetched,
  progress: LexofficeImportProgress,
): Promise<Voucher[]> {
  const createdAt = new Map(vouchers.map((v) => [v.lexofficeId, v.createdAt]));
  const rowsThen = fetched.rowsAt((key) => createdAt.get(key));
  const entries = vouchers
    .filter((v) => !v.changed && !v.stateAt && !v.outdated && (v.importId === importId || !isProven(v)))
    .map((voucher) => ({ voucher, rows: rowsThen(voucher) }));
  return store(
    actor,
    entries.filter((e) => e.rows.length > 0),
    progress,
  );
}

/** Korrekturen und Statusverläufe stehen nicht in der OpenAPI; ohne sie (404, dann null) bleibt es bei den Bankzuordnungen */
async function optional<T>(items: AsyncGenerator<T>): Promise<T[] | null> {
  const out: T[] = [];
  try {
    for await (const item of items) out.push(item);
  } catch (error) {
    if (error instanceof SevdeskApiError && error.status === 404) return null;
    throw error;
  }
  return out;
}
