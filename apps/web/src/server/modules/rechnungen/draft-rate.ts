import {
  CURRENCY_CODE,
  formatRateMonth,
  istTabellenkurs,
  parseExchangeRate,
  rateMonth,
  TABELLENKURS_QUELLEN,
  TAX_TREATMENTS,
  totalsFromTaxes,
} from "@haben/core";
import { and, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { withActor } from "../../db/actor.ts";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { type Company, loadCompany, NO_RATE, resolveExchangeRate, type RateFields } from "../stammdaten/index.ts";
import { lockInvoice } from "./advance-vat.ts";
import type { DraftInput } from "./draft-schema.ts";
import { InvoiceError } from "./invoice-error.ts";
import { euroTaxes, storeInvoiceTaxes } from "./invoice-taxes.ts";
import { today } from "../../today.ts";
import { advanceCurrencyIssue } from "./advance-currency.ts";
import type { Invoice, InvoiceLine } from "./invoices.ts";

/* Währung und Umrechnungskurs von Rechnungsentwürfen */

/** Bis 2^53 sind Cent in JavaScript genau (#2587): ein sehr kleiner Kurs darf sie nicht sprengen */
export const MAX_EURO_CENTS = Number.MAX_SAFE_INTEGER;

/** Monat der Leistung für den Umrechnungskurs: Ende des Leistungszeitraums, sonst das Rechnungsdatum */
export const serviceDate = (input: { issueDate: string; serviceFrom?: string | null; serviceTo?: string | null }) =>
  input.serviceTo ?? input.serviceFrom ?? input.issueDate;

/**
 * Storno, Korrektur und Rechnungsaustausch behalten die Währung und den Kurs des ursprünglichen Belegs.
 * Sonst gilt der Monat der Leistung (resolveExchangeRate), auch wenn sie nach dem Rechnungsdatum liegt; anders als bei
 * Belegen (kursdatumBeleg), die dann das Belegdatum nehmen.
 */
export async function draftRate(tx: Tx, input: DraftInput, correctsId: string | null, previous: Invoice | null): Promise<{ currency: string } & RateFields> {
  const originalId = correctsId ?? input.replacesInvoiceId;
  if (originalId) {
    const [original] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, originalId));
    if (original) {
      const originalRate = original.exchangeRate ? parseExchangeRate(original.exchangeRate) : null;
      if (input.replacesInvoiceId && input.currency && input.currency.trim().toUpperCase() !== original.currency) {
        throw new InvoiceError("Die Währung muss mit der ersetzten Rechnung übereinstimmen.");
      }
      if (input.replacesInvoiceId && input.exchangeRate?.trim() && parseExchangeRate(input.exchangeRate) !== originalRate) {
        throw new InvoiceError("Der Umrechnungskurs muss mit der ersetzten Rechnung übereinstimmen.");
      }
      return {
        currency: original.currency,
        exchangeRate: originalRate,
        exchangeRateSource: original.exchangeRateSource,
        exchangeRateDate: original.exchangeRateDate,
      };
    }
  }
  // Die Server Functions prüfen das Eingabeschema schon; hier nur die Felder der Währung, in der Form des Schemas
  const currency = (input.currency ?? "EUR").trim().toUpperCase();
  if (currency === "EUR") return { currency, ...NO_RATE };
  if (!CURRENCY_CODE.test(currency)) throw new InvoiceError("Währung als dreistelliger Code, z. B. USD.");
  const exchangeRate = input.exchangeRate?.trim() ? parseExchangeRate(input.exchangeRate) : null;
  if (input.exchangeRate?.trim() && !exchangeRate) throw new InvoiceError("Umrechnungskurs ungültig, z. B. 1,0812.");
  const { tageskurs } = await loadCompany(tx);
  const rate = await resolveExchangeRate(
    tx,
    { currency, date: serviceDate(input), exchangeRate, exchangeRateDate: input.exchangeRateDate ?? null },
    previous && previous.currency === currency ? previous : null,
    tageskurs,
  );
  return { currency, ...rate };
}

/**
 * Entwurf in Fremdwährung ohne Kurs, dessen USt-Umrechnungskurs inzwischen veröffentlicht ist: Kurs übernehmen und die
 * gespeicherten Originalbeträge in Euro umrechnen. true, wenn sich etwas geändert hat.
 */
export async function applyRateToDraft(tx: Tx, invoice: Invoice): Promise<boolean> {
  // Ohne Kurs oder mit übernommenem USt-Kurs: Ein eigener Kurs bleibt, ein geänderter Tabellenkurs (etwa der amtliche statt
  // eines vorab von Hand eingetragenen) gilt auch für den Entwurf
  if (invoice.status !== "draft" || invoice.currency === "EUR" || invoice.correctsId || invoice.replacesInvoiceId) return false;
  if (invoice.exchangeRate && !istTabellenkurs(invoice.exchangeRateSource)) return false;
  const rate = await resolveExchangeRate(
    tx,
    { currency: invoice.currency, date: serviceDate(invoice), exchangeRate: null, exchangeRateDate: null },
    null,
    false,
  );
  if (
    !rate.exchangeRate ||
    (invoice.exchangeRate &&
      parseExchangeRate(invoice.exchangeRate) === rate.exchangeRate &&
      invoice.exchangeRateSource === rate.exchangeRateSource &&
      invoice.exchangeRateDate === rate.exchangeRateDate)
  )
    return false;
  const rows = await tx.select().from(schema.invoiceTaxes).where(eq(schema.invoiceTaxes.invoiceId, invoice.id));
  const taxes = euroTaxes(
    rows.map((r) => ({ rate: r.rate, base: r.originalBase ?? 0, tax: r.originalTax ?? 0 })),
    invoice.currency,
    rate.exchangeRate,
  );
  if (taxes.some((t) => Math.abs(t.base) > MAX_EURO_CENTS || Math.abs(t.tax) > MAX_EURO_CENTS)) return false;
  await storeInvoiceTaxes(tx, invoice.id, taxes);
  const totals = totalsFromTaxes(taxes);
  await tx
    .update(schema.invoices)
    .set({ ...rate, net: totals.net, tax: totals.tax, gross: totals.gross, updatedAt: new Date() })
    .where(eq(schema.invoices.id, invoice.id));
  return true;
}

/** Entwürfe in Fremdwährung ohne Kurs oder mit geändertem USt-Kurs umrechnen (nach dem Abruf der Kurse); Zahl der Entwürfe */
export async function applyPublishedRatesToDrafts(actor: string): Promise<number> {
  const drafts = await db
    .select({ id: schema.invoices.id })
    .from(schema.invoices)
    .where(
      and(
        eq(schema.invoices.status, "draft"),
        ne(schema.invoices.currency, "EUR"),
        or(isNull(schema.invoices.exchangeRate), inArray(schema.invoices.exchangeRateSource, [...TABELLENKURS_QUELLEN])),
      ),
    );
  let count = 0;
  for (const { id } of drafts) {
    const changed = await withActor(actor, async (tx) => {
      const invoice = await lockInvoice(tx, id);
      return invoice ? applyRateToDraft(tx, invoice) : false;
    });
    if (changed) count++;
  }
  return count;
}

/** Was gegen eine Rechnung in Fremdwährung spricht */
export async function currencyIssues(invoice: Invoice, lines: InvoiceLine[], company: Company, vorschau: Db | Tx | null): Promise<string[]> {
  const issues: string[] = [];
  const advanceIssue = advanceCurrencyIssue(invoice, lines);
  if (advanceIssue) issues.push(advanceIssue);
  // Bei Ist-Versteuerung ist das Entgelt mit dem Kurs des Monats umzurechnen, in dem es vereinnahmt wird (Abschn. 16.4
  // UStAE); Haben rechnet mit dem Kurs der Rechnung. Ohne deutsche Umsatzsteuer (Leistung an ein Unternehmen im Ausland,
  // § 13b, steuerfrei) spielt das keine Rolle, mit deutscher Steuer wäre die Voranmeldung um die Kursänderung falsch.
  // Das gilt auch als Kleinunternehmer für eine Leistung aus der Zeit davor (#2938).
  if (
    invoice.kind === "rechnung" &&
    company.versteuerung === "ist" &&
    TAX_TREATMENTS[invoice.taxTreatment].vatPayable &&
    lines.some((line) => line.taxRate > 0)
  ) {
    issues.push("Rechnungen in Fremdwährung mit deutscher Umsatzsteuer gehen nur bei Soll-Versteuerung; bei Ist-Versteuerung in Euro abrechnen");
  }
  const month = rateMonth(serviceDate(invoice));
  const alterMonatskurs =
    invoice.dateOnFinalize && !invoice.replacesInvoiceId && istTabellenkurs(invoice.exchangeRateSource) && invoice.exchangeRateDate !== `${month}-01`;
  if (!invoice.exchangeRate || alterMonatskurs) {
    // Der Editor prüft ohne Schreibzugriff. Beim Festschreiben muss der Kurs bereits übernommen worden sein.
    if (vorschau && invoice.dateOnFinalize && !invoice.replacesInvoiceId) {
      const kurs = await resolveExchangeRate(
        vorschau,
        { currency: invoice.currency, date: serviceDate(invoice), exchangeRate: null, exchangeRateDate: null },
        null,
        false,
      );
      if (kurs.exchangeRate) return issues;
    }
    issues.push(
      month >= rateMonth(today())
        ? `Umrechnungskurs für ${formatRateMonth(month)} noch nicht veröffentlicht; trag einen Kurs von Hand ein oder warte bis nach Monatsende`
        : `Umrechnungskurs für ${invoice.currency} ${formatRateMonth(month)} fehlt`,
    );
  }
  return issues;
}
