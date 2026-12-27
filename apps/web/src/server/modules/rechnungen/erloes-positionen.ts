import {
  discountFromColumns,
  documentDiscountShare,
  hatErloesziel,
  netOf,
  type DocumentDiscountShare,
  type Erloeswaehrung,
  type InvoiceRevenuePosition,
  type InvoiceTotals,
  type PriceMode,
  type TaxBreakdown,
} from "@haben/core";
import { asc, eq, inArray } from "drizzle-orm";
import { schema, type Db, type Tx } from "../../db/index.ts";
import { prepareCostCenterCodes, type CostCenterAssignment } from "../kostenstellen/index.ts";
import { loadCompany } from "../stammdaten/index.ts";
import { invoiceDocumentTotals } from "./invoice-taxes.ts";
import type { Invoice, InvoiceLine } from "./invoices.ts";

type Zugeordnet = Pick<InvoiceLine, "taxRate" | "net"> & Partial<Pick<InvoiceLine, "deductionOf" | "ownAccountId">> & CostCenterAssignment;

/** Positionen eines Belegs mit den Kennungen ihrer Kostenstellen und eigenen Erlöskonten, dazu seine Steuerzeilen in Euro und bei Fremdwährung der Kurs */
export interface Belegpositionen {
  positionen: InvoiceRevenuePosition[];
  lines: readonly InvoiceLine[];
  taxes: InvoiceTotals["taxes"];
  waehrung?: Erloeswaehrung | undefined;
}

export const traegtErloesziel = (positionen: readonly InvoiceRevenuePosition[]) => positionen.some(hatErloesziel);

/** Ohne Kostenstelle und eigenes Erlöskonto zählt der Betrag je Steuersatz: Die Positionen sind dann nicht zu verteilen und müssen auch nicht aufgehen */
export const oderJeSatz = (positionen: InvoiceRevenuePosition[], steuern: readonly TaxBreakdown[]): InvoiceRevenuePosition[] =>
  traegtErloesziel(positionen) ? positionen : steuern.map(({ rate, base }) => ({ taxRate: rate, net: base }));

/**
 * Nummern der eigenen Erlöskonten (#1281) im Kontenrahmen der Firma. Ein Konto aus einem früheren Kontenrahmen fehlt: Die
 * Position bucht dann auf das eingebaute Konto, das für Steuer und EÜR dasselbe ist.
 */
async function eigeneErloeskonten(q: Db | Tx, positionen: readonly Zugeordnet[]): Promise<Map<string, string>> {
  const ids = [...new Set(positionen.flatMap(({ ownAccountId }) => ownAccountId ?? []))];
  if (!ids.length) return new Map();
  const t = schema.ownAccounts;
  const { kontenrahmen } = await loadCompany(q);
  const konten = await q.select({ id: t.id, account: t.account, kontenrahmen: t.kontenrahmen }).from(t).where(inArray(t.id, ids));
  return new Map(konten.filter((k) => k.kontenrahmen === kontenrahmen).map((k) => [k.id, k.account]));
}

/** Kostenstelle und Konto einer Position sind unveränderlich. Archivierte Zuordnungen bleiben buchbar. */
export async function mitErloesziel(
  q: Db | Tx,
  positionen: readonly Zugeordnet[],
  discount?: DocumentDiscountShare,
  neueNettos?: readonly number[],
): Promise<InvoiceRevenuePosition[]> {
  const codes = await prepareCostCenterCodes(q, positionen, false);
  const konten = await eigeneErloeskonten(q, positionen);
  return positionen.map((line, i) => ({
    taxRate: line.taxRate,
    net: neueNettos?.[i] ?? line.net,
    deductionOf: line.deductionOf,
    discount,
    ...codes(line, { allowArchived: true }),
    ...(line.ownAccountId ? { konto: konten.get(line.ownAccountId) ?? null } : {}),
  }));
}

/** Wie `mitErloesziel`, ohne eine Zuordnung am Beleg undefined: Dann bucht er je Satz auf das eingebaute Konto */
export async function zugeordneteErloesPositionen(q: Db | Tx, positionen: readonly Zugeordnet[], discount?: DocumentDiscountShare) {
  return positionen.some(({ kost1Id, kost2Id, ownAccountId }) => kost1Id || kost2Id || ownAccountId) ? mitErloesziel(q, positionen, discount) : undefined;
}

export const belegrabatt = (beleg: Invoice, lines: readonly InvoiceLine[]) =>
  documentDiscountShare(
    lines.map((line) => ({ ...line, discount: discountFromColumns(line.discountPercent, line.discountAmount) })),
    discountFromColumns(beleg.discountPercent, beleg.discountAmount),
  );

/** `neu`: Positionen eines Belegs, der noch nicht gespeichert ist (Buchungsvorschau, #3743) */
export async function belegpositionen(q: Db | Tx, beleg: Invoice, taxes: InvoiceTotals["taxes"], neu?: InvoiceLine[]): Promise<Belegpositionen> {
  const t = schema.invoiceLines;
  const lines = neu ?? (await q.select().from(t).where(eq(t.invoiceId, beleg.id)).orderBy(asc(t.position)));
  const waehrung =
    beleg.currency !== "EUR" && beleg.exchangeRate ? { kurs: beleg.exchangeRate, original: (await invoiceDocumentTotals(beleg.id, q)).taxes } : undefined;
  return { positionen: await mitErloesziel(q, lines, belegrabatt(beleg, lines)), lines, taxes, waehrung };
}

/**
 * Abgezogenes Netto je Abschlagsrechnung und Satz, wie es auf der Schlussrechnung steht, in deren Währung. Der heutige
 * Stand der Abschlagsrechnung taugt dafür nicht: Eine Korrektur nach dem Storno der Schlussrechnung änderte sonst die
 * Aufteilung, die schon gebucht ist (#3861).
 */
export function abzuegeDerPositionen(
  lines: readonly Pick<InvoiceLine, "deductionOf" | "taxRate" | "unitPrice">[],
  priceMode: PriceMode,
): Map<string, TaxBreakdown[]> {
  const abzuege = new Map<string, TaxBreakdown[]>();
  for (const { deductionOf, taxRate, unitPrice } of lines) {
    if (!deductionOf) continue;
    abzuege.set(deductionOf, [...(abzuege.get(deductionOf) ?? []), { rate: taxRate, base: -netOf(unitPrice, taxRate, priceMode), tax: 0 }]);
  }
  return abzuege;
}
