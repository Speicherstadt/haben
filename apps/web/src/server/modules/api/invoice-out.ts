import { arbeitskostenFelder, discountFromColumns, naechsteRate } from "@haben/core";
import type { z } from "zod";
import { referenzWerte } from "../../../lib/referenzen.ts";
import { deductionIds, getInvoice, listInvoices, manualDispatchesFor, rechnungZahlungen, type ManualDispatch, type RatenStand } from "../rechnungen/index.ts";
import type { ApiRequest } from "./http.ts";
import { deliveryAddressOf, type invoiceSchema, type invoiceSummarySchema } from "./schemas.ts";

/* Die Rechnung, wie die REST-API sie liefert, in der Liste und einzeln */

type Summary = z.output<typeof invoiceSummarySchema>;
type ListRow = Awaited<ReturnType<typeof listInvoices>>[number];

function installmentsOut({ agreedOn, faelligLautRechnung, stand }: RatenStand): Summary["installments"] {
  const next = naechsteRate(stand);
  return {
    agreedOn,
    invoiceDueDate: faelligLautRechnung,
    count: stand.length,
    next: next ? { number: next.nr, dueDate: next.dueDate, open: next.open } : null,
  };
}

export function summaryOut(row: ListRow, baseUrl: string, markiert: ManualDispatch | undefined): Summary {
  return {
    id: row.id,
    kind: row.kind,
    documentType: row.documentType,
    status: row.status,
    listStatus: row.listStatus,
    sentOn: markiert?.sentOn ?? null,
    sentChannel: markiert?.channel ?? null,
    number: row.number,
    contactId: row.contactId,
    customer: row.customer,
    issueDate: row.issueDate,
    dueDate: row.dueDate,
    installments: row.raten && installmentsOut(row.raten),
    net: row.net,
    gross: row.gross,
    paid: row.paid,
    open: row.open,
    externalSource: row.externalSource,
    externalId: row.externalId,
    paymentReference: row.paymentReference,
    recurringId: row.recurringId,
    recurringDate: row.recurringDate,
    url: `${baseUrl}/rechnungen/${row.id}`,
  };
}

function invoiceOut({ row, invoice, lines, payments, markiert }: Loaded, baseUrl: string): z.output<typeof invoiceSchema> {
  return {
    ...summaryOut(row, baseUrl, markiert),
    correctsId: invoice.correctsId,
    replacesInvoiceId: invoice.replacesInvoiceId,
    quoteId: invoice.quoteId,
    serviceFrom: invoice.serviceFrom,
    serviceTo: invoice.serviceTo,
    paymentTermDays: invoice.paymentTermDays,
    paymentMethod: invoice.paymentMethod,
    sepaMandateId: invoice.sepaMandateId,
    paidVia: invoice.paidVia,
    paidOn: invoice.paidOn,
    skonto: invoice.skonto,
    format: invoice.format,
    intro: invoice.intro,
    note: invoice.note,
    propertyRetention: invoice.propertyRetention,
    attachmentsInEInvoice: invoice.attachmentsInEInvoice,
    ...referenzWerte(invoice),
    deliveryAddress: deliveryAddressOf(invoice),
    language: invoice.language,
    taxTreatment: invoice.taxTreatment,
    exemptionReason: invoice.exemptionReason,
    taxDetails: invoice.taxDetails,
    priceMode: invoice.priceMode,
    currency: invoice.currency,
    exchangeRate: invoice.exchangeRate,
    tax: invoice.tax,
    variant: invoice.variant,
    deducts: invoice.variant === "schluss" ? deductionIds(lines) : [],
    discount: discountFromColumns(invoice.discountPercent, invoice.discountAmount),
    lines: lines.map(
      ({
        position,
        description,
        detail,
        itemNumber,
        quantity,
        unit,
        unitPrice,
        taxRate,
        net,
        heading,
        textAfter,
        subtotalAfter,
        hidePrice,
        deductionOf,
        kaution,
        ...kosten
      }) => ({
        position,
        description,
        detail,
        itemNumber,
        quantity,
        unit,
        unitPrice,
        taxRate,
        net,
        ...arbeitskostenFelder(kosten),
        heading,
        textAfter: textAfter ?? "",
        subtotalAfter,
        hidePrice,
        deductionOf,
        kaution: kaution ?? false,
      }),
    ),
    createdAt: invoice.createdAt.toISOString(),
    updatedAt: invoice.updatedAt.toISOString(),
    lockedAt: invoice.lockedAt?.toISOString() ?? null,
    payments,
  };
}

/** Rechnung mit Positionen und Stand aus der Rechnungsliste, oder null */
type Loaded = NonNullable<Awaited<ReturnType<typeof loadInvoice>>>;

async function loadInvoice(id: string, today: string) {
  const [detail, [row], payments, markierungen] = await Promise.all([
    getInvoice(id),
    listInvoices(today, id),
    rechnungZahlungen(id),
    manualDispatchesFor([id]),
  ]);
  return detail && row ? { ...detail, row, payments, markiert: markierungen.get(row.id) } : null;
}

/** Die Rechnung, wie GET /rechnungen/{id} sie liefert, oder null */
export async function invoiceBody(id: string, request: Pick<ApiRequest, "today" | "baseUrl">): Promise<z.output<typeof invoiceSchema> | null> {
  const loaded = await loadInvoice(id, request.today);
  return loaded ? invoiceOut(loaded, request.baseUrl) : null;
}
