import {
  LEGACY_DISCOUNT_TYPES,
  LEGACY_PAYMENT_ADJUSTMENTS,
  LEGACY_RECEIPT_TYPES,
  legacySettlement,
  settlementTaxShares,
  type TaxShare,
  type TurnoverClassification,
} from "@haben/core";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { effectiveAmount, effectiveDirection, effectiveTaxes } from "./sevdesk-richtung.ts";
import { effectivePayDate, effectivePayment, effectiveStatus, gueltigeFassung, paymentHistoryIssue, unclearFrom } from "./payment-history.ts";
import { legacyTakeoverCutoff } from "./altbestand-stichtag.ts";
import { taxTypeOf } from "./altbestand-steuerart.ts";
import { turnoverRange, unknownTurnover, type GesamtumsatzItem } from "./gesamtumsatz-quellen.ts";

/** Nur die ausdrücklich gespeicherte Steuerart, nie Konto, Rechnungstext oder Kundenland. */
export function legacyTurnoverClassification(taxType: string | null): TurnoverClassification | null {
  switch (taxType) {
    case "net":
    case "gross":
    case "constructionService13b":
    case "photovoltaicEquipment":
      return { kind: "domestic" };
    case "vatfree":
      return { kind: "section4", provision: null, ancillary: null };
    case "thirdPartyCountryService":
    case "externalService13b":
      return { kind: "foreign", confirmed: false };
    case "thirdPartyCountryDelivery":
      return { kind: "section4", provision: { number: "1", letter: "a" }, ancillary: null };
    case "intraCommunitySupply":
      return { kind: "section4", provision: { number: "1", letter: "b" }, ancillary: null };
    default:
      return null;
  }
}

/**
 * Nennt die Quelle den Tag des Ausgleichs selbst? Die Web-Sicherung aus Lexware Office (`webPayments`) und FastBill ohne
 * PAID_DATE nicht: Dort ist `paidDate` der Tag der letzten bekannten Einzelzahlung. Auch ein PAID_DATE an einer
 * Rechnung, die FastBill als unbezahlt führt, belegt keinen Ausgleich („Date of received payment“,
 * https://apidocs.fastbill.com/fastbill/en/invoice.html). Ein nachgetragener Stand (#4516) sagt
 * nicht, ob er aus der API oder der Sicherung kommt, und gilt deshalb auch als abgeleitet.
 */
const paidDateFromSource = sql<boolean>`case lexoffice_vouchers.source
  when 'fastbill' then coalesce(lexoffice_vouchers.raw->>'PAID_DATE', '') ~ '^[1-9]'
    and lower(coalesce(lexoffice_vouchers.raw->>'STATE', '')) not in ('unpaid', 'overdue')
  when 'lexoffice' then lexoffice_vouchers.raw->>'quelle' is distinct from 'lexware-web'
    and not exists (select 1 from legacy_payment_states state where state.voucher_id = lexoffice_vouchers.id)
  else true end`;

async function archiveRows(q: Db | Tx) {
  const v = schema.lexofficeVouchers;
  return q
    .select({
      id: v.id,
      source: v.source,
      status: effectiveStatus("lexoffice_vouchers"),
      number: v.number,
      date: v.date,
      currency: v.currency,
      net: effectiveAmount("lexoffice_vouchers", "net"),
      tax: effectiveAmount("lexoffice_vouchers", "tax"),
      gross: effectiveAmount("lexoffice_vouchers", "gross"),
      taxes: effectiveTaxes("lexoffice_vouchers"),
      payment: effectivePayment("lexoffice_vouchers"),
      taxType: sql<string | null>`${taxTypeOf("lexoffice_vouchers")}`,
      payDate: effectivePayDate("lexoffice_vouchers"),
      paidDateFromSource,
    })
    .from(v)
    .where(and(eq(effectiveDirection("lexoffice_vouchers"), "einnahme"), gueltigeFassung("lexoffice_vouchers")));
}

type Voucher = Awaited<ReturnType<typeof archiveRows>>[number];

/** Minderungen ohne Geldfluss: kein vereinnahmtes Entgelt */
const NOT_TURNOVER: ReadonlySet<string> = new Set([...LEGACY_DISCOUNT_TYPES, "irrecoverableReceivable"]);

function paymentProblem(v: Voucher): string | null {
  if (v.payment?.history === "storno") return null;
  const existing = paymentHistoryIssue(v);
  if (existing) return existing;
  if (!v.payment)
    return ["paid", "partlyPaid", "unknown"].includes(v.status)
      ? "Der historische Zahlungsstatus belegt weder einzelne Beträge noch deren Zahlungstage."
      : null;
  if (!v.payment.items.length && (v.status === "paid" || v.status === "partlyPaid" || Math.abs(v.payment.openAmount) !== Math.abs(v.gross)))
    return "Die historische Zahlungsverdichtung belegt keine vollständigen Einzelzahlungen.";
  if (v.payment.items.some((p) => p.amount !== 0 && (!p.date || !Number.isSafeInteger(p.amount))))
    return "Einzelzahlungen enthalten ein unbekanntes Datum oder einen unbekannten Betrag.";
  const { mixed } = legacySettlement(v.payment.items);
  if (mixed || !settlesPaidAmount(v, v.payment))
    return "Die Einzelzahlungen erklären den historischen Zahlungsstand nicht vollständig oder enthalten ungeklärte Rückbuchungen.";
  return null;
}

/** Erklären die Einzelzahlungen den bezahlten Betrag? Zahlung und Rückbuchung dürfen dabei gemischt sein. */
const settlesPaidAmount = (v: Voucher, payment: NonNullable<Voucher["payment"]>): boolean =>
  legacySettlement(payment.items).settled === Math.abs(v.gross) - Math.abs(payment.openAmount);

/**
 * Kann der Beleg mit unklarem Zahlungsstand ab `start` noch Entgelt gebracht haben? Es zählt im Jahr der Vereinnahmung
 * (§ 19 Abs. 2 UStG), also nicht mehr, wenn der Beleg vorher ausgeglichen war und auch keine Einzelzahlung (etwa eine
 * Rückbuchung) später liegt. `paidDate` ist laut Lexware „the date of the last payment“ (https://developers.lexware.io/docs/,
 * Payments). Nur „balanced“ genügt: Ein bloßes „paid“ sagt nicht, woher das Datum kommt
 * (Accountable setzt ersatzweise das Belegdatum ein, bisher nur bei Ausgaben).
 */
function mayAffectFrom(v: Voucher, start: string): boolean {
  if (paymentHistoryIssue(v)) return unclearFrom(v, start);
  const payment = v.payment;
  if (payment?.status !== "balanced" || payment.openAmount !== 0 || !payment.paidDate) return true;
  if (!v.paidDateFromSource && !settlesPaidAmount(v, payment)) return true;
  return payment.paidDate >= start || payment.items.some((p) => p.amount !== 0 && (!p.date || p.date >= start));
}

function legacyItems(v: Voucher, year: number, cutoff: string | undefined): GesamtumsatzItem[] {
  const { start, end } = turnoverRange(year);
  if (v.payment?.history === "storno") return [];
  // Zu einem übernommenen Posten zählt das Archiv nur bis zum Stichtag, danach die Zahlung in Haben
  if (cutoff && cutoff < start) return [];
  const problem = paymentProblem(v);
  if (problem) {
    if (!mayAffectFrom(v, start)) return [];
    return [unknownTurnover("legacy", `history:${v.id}`, v.number || "Historischer Zahlungsstand", null, null, problem)];
  }
  const classification = legacyTurnoverClassification(v.taxType);
  const totals = { net: v.net, tax: v.tax, gross: v.gross, taxes: v.taxes.map((t) => ({ rate: t.rate, base: t.net, tax: t.tax })) };
  let settled = 0;
  const recorded: TaxShare[] = [];
  return (v.payment?.items ?? []).flatMap((payment, index) => {
    if (payment.amount === 0) return [];
    // Mahngebühr und Kursschwankung (sevDesk, #3629) berichtigen die Zahlung auf das Entgelt, mit Vorzeichen gegen sie
    const monetary = LEGACY_RECEIPT_TYPES.has(payment.type) || LEGACY_PAYMENT_ADJUSTMENTS.has(payment.type);
    const shares = monetary && totals.gross !== 0 && totals.taxes.length ? settlementTaxShares(totals, settled, recorded, payment.amount) : null;
    if (shares) {
      settled += payment.amount;
      recorded.push(...shares);
    }
    if (payment.date < start || payment.date >= end || (cutoff && payment.date > cutoff)) return [];
    const item = unknownTurnover(
      "legacy",
      `${v.id}:${index}`,
      v.number || "Historische Zahlung",
      payment.date,
      payment.amount,
      "Die historische Zahlung ist keiner ausreichend geklärten Ausgangsleistung zugeordnet.",
    );
    if (NOT_TURNOVER.has(payment.type)) return [{ ...item, classification: { kind: "not_turnover" } as const }];
    if (payment.type === "partPaymentCreditNote") return [{ ...item, uncertainty: "Die Verrechnung hat keinen bestätigten Bezug auf vereinnahmtes Entgelt." }];
    if (v.currency !== "EUR" || !shares) return [item];
    return [
      {
        ...item,
        classification,
        net: shares.reduce((sum, p) => sum + p.base, 0),
        basisSource: "derived" as const,
        uncertainty: classification ? undefined : item.uncertainty,
      },
    ];
  });
}

/** Archivzahlungen bis zum bestätigten Übernahmestichtag, danach Zahlungen aus den nativen Nebenbüchern. */
export async function legacyTurnoverItems(year: number, q: Db | Tx): Promise<GesamtumsatzItem[]> {
  const [rows, takenOver] = await Promise.all([
    archiveRows(q),
    q.select({ id: schema.invoices.lexofficeVoucherId }).from(schema.invoices).where(isNotNull(schema.invoices.lexofficeVoucherId)),
  ]);
  const ids = new Set(takenOver.map((v) => v.id));
  const cutoff = ids.size ? await legacyTakeoverCutoff(undefined, q) : null;
  return rows.flatMap((v) => legacyItems(v, year, ids.has(v.id) ? cutoff?.date : undefined));
}

/** Übernommene §-4-/Auslandsfälle dürfen durch die frühere pauschale „regulaer“-Übernahme nicht geklärt erscheinen. */
export async function takenOverClassifications(ids: string[], q: Db | Tx) {
  const result = new Map<string, TurnoverClassification | null>();
  const v = schema.lexofficeVouchers;
  for (let i = 0; i < ids.length; i += 5000) {
    const rows = await q
      .select({ id: v.id, taxType: sql<string | null>`${taxTypeOf("lexoffice_vouchers")}` })
      .from(v)
      .where(inArray(v.id, ids.slice(i, i + 5000)));
    for (const row of rows) result.set(row.id, legacyTurnoverClassification(row.taxType));
  }
  return result;
}
