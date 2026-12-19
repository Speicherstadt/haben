import { formatRateMonth, outgoingTaxIssues, rateMonth, TAX_TREATMENTS } from "@haben/core";
import { land } from "../../../lib/land.ts";
import { validateForFormat } from "@haben/dokumente";
import { and, eq, ne, or, sql } from "drizzle-orm";
import { db, schema, type Db, type Tx } from "../../db/index.ts";
import { today } from "../../today.ts";
import { ansprechpartnerSnapshot, loadCompany, loadUnitCodes, sellerIssues } from "../stammdaten/index.ts";
import { advanceCurrencyIssue } from "./advance-currency.ts";
import { deductedRefs, deductionIds, deductionProblems, openAbschlaege } from "./advance-deductions.ts";
import { cancelledIds } from "./cancelled-invoices.ts";
import { originalProblem, reductionProblem } from "./correction-checks.ts";
import { serviceDate } from "./draft-rate.ts";
import { buyerFrom, buyerIssues, documentFor, draftSeller } from "./invoice-document.ts";
import { kleinunternehmerAmLeistungstag } from "./kleinunternehmer-leistung.ts";
import { loadReplacement, normalReplacementId, replacementPerformanceDate, replacementProblem } from "./invoice-replacement.ts";
import { invoiceVatDate } from "./invoice-tax.ts";
import { documentReference } from "./invoice-finalize-columns.ts";
import { invoiceDocumentTotals, invoiceTotalsById } from "./invoice-taxes.ts";
import { getInvoice, type Invoice, type InvoiceLine } from "./invoices.ts";
import { directDebitFor, directDebitIssues } from "./lastschrift.ts";
import { serviceEntryCustomerIssues } from "./leistungen-kunde.ts";
import { timesheetIssues } from "./stundennachweis.ts";
import { billsWholeQuote, otherBillingPathIssues } from "./quote-billing.ts";
import { versteuerungIssues } from "./versteuerung-pruefung.ts";
import { rechnungMitPlatzhaltern } from "./beleg-platzhalter.ts";

type Company = Awaited<ReturnType<typeof loadCompany>>;

/** Prüft, ob ein Entwurf festgeschrieben werden kann; leere Liste = bereit. */
export async function finalizeIssues(id: string, q: Db | Tx = db): Promise<string[]> {
  const data = await getInvoice(id, q);
  if (!data) return ["Rechnung nicht gefunden"];
  const { invoice, lines, contact } = data;
  const company = await loadCompany(q);
  const issues = sellerIssues(company, invoice.kind === "rechnung" && invoice.paymentMethod !== "bereits_bezahlt").map((issue) => `Firmendaten: ${issue}`);
  // Storno und Korrektur übernehmen die Behandlung des Originals, auch nach einem Wechsel der Einstellung (Abschn. 19.7
  // Abs. 3 und 8 UStAE); eine Rechnung richtet sich nach dem Stand im Jahr der Leistung (#2014, #2938), ein Ersatz ohne
  // eigenen Leistungszeitraum nach dem des Originals
  if (invoice.kind === "rechnung") {
    const leistungstag = replacementPerformanceDate(invoice, await loadReplacement(invoice, q));
    const amLeistungstag = await kleinunternehmerAmLeistungstag(company, invoice.taxTreatment, leistungstag, q);
    issues.push(...outgoingTaxIssues(invoice.taxTreatment, invoice.taxDetails, company.kleinunternehmer, land.inland, amLeistungstag));
  }
  issues.push(...(await versteuerungIssues(company, invoice.issueDate, q)));
  issues.push(...buyerIssues(company.invoiceNumberFormat, contact, data.corrects, company.invoiceCounterPerCustomer));
  // § 13b Abs. 4 Satz 2 UStG: Bei Anzahlungen auf eine Bauleistung entsteht die Steuer des Kunden mit der Zahlung, Kz 60
  // folgt ihr. Das bildet Haben noch nicht ab (#1934).
  if (invoice.taxTreatment === "bauleistung_13b" && invoice.variant !== null) {
    issues.push(
      "Abschlags- und Schlussrechnungen mit Bauleistung im Inland (§ 13b UStG) unterstützt Haben noch nicht; stell eine Rechnung über die erbrachte Leistung",
    );
  }
  if (invoice.advanceType === "teilleistung") {
    if (!invoice.serviceFrom) issues.push("Leistungsdatum der erbrachten Teilleistung fehlt");
    if ((invoice.serviceTo ?? invoice.serviceFrom ?? "") > invoice.issueDate) issues.push("Die Teilleistung ist am Rechnungsdatum noch nicht erbracht");
  }
  if (invoice.variant === "schluss" && (await invoiceVatDate(invoice, q)) > invoice.issueDate) {
    issues.push("Die Schlussleistung ist am Rechnungsdatum noch nicht erbracht");
  }
  if (lines.length === 0) issues.push("Keine Positionen");
  if (invoice.correctsId) {
    const [original] = await q.select().from(schema.invoices).where(eq(schema.invoices.id, invoice.correctsId));
    const problem = original
      ? ((await originalProblem(original, q, invoice)) ?? (await reductionProblem(invoice, original, q)))
      : "Die korrigierte Rechnung fehlt";
    if (problem) issues.push(problem);
  }
  const replacement = await loadReplacement(invoice, q);
  if (normalReplacementId(invoice)) {
    const problem = await replacementProblem(invoice, replacement, q);
    if (problem) issues.push(problem);
  }
  if (invoice.variant === "schluss") {
    const deducts = deductionIds(lines);
    if (deducts.length === 0) issues.push("Keine Abschlagsrechnung abgezogen");
    issues.push(
      ...(
        await deductionProblems(
          id,
          { contactId: invoice.contactId, deducts, taxTreatment: invoice.taxTreatment, taxDetails: invoice.taxDetails, currency: invoice.currency },
          q,
        )
      ).problems,
    );
    if (invoice.gross < 0) issues.push("Die Abschläge übersteigen die Gesamtleistung");
  } else if (invoice.kind === "rechnung" && invoice.gross <= 0) issues.push("Gesamtbetrag muss positiv sein");
  if (invoice.kind === "korrektur" && invoice.gross >= 0) issues.push("Eine Rechnungskorrektur muss den Betrag mindern");
  if (invoice.quoteId) issues.push(...(await quoteIssues(invoice, invoice.quoteId, lines, q)));
  issues.push(...(await otherBillingPathIssues(invoice, q)));
  if (invoice.currency !== "EUR") issues.push(...currencyIssues(invoice, lines, company));
  issues.push(...(await directDebitIssues(invoice, company, q)), ...(await serviceEntryCustomerIssues(q, id, invoice.contactId)));
  issues.push(...(await timesheetIssues(q, id, lines)));
  if (contact && issues.length === 0) {
    const preview = rechnungMitPlatzhaltern(
      documentFor(
        invoice,
        lines,
        await invoiceDocumentTotals(id, q),
        (await invoiceTotalsById([id], q)).get(id)!,
        await draftSeller(q, company, invoice),
        buyerFrom(contact, await ansprechpartnerSnapshot(q, invoice.contactPersonId)),
        "VORSCHAU",
        documentReference(data.corrects ?? replacement),
        await deductedRefs(lines, q),
        await directDebitFor(invoice, company, q),
        await loadUnitCodes(q),
      ),
      company,
    );
    issues.push(...validateForFormat(preview));
  }
  return issues;
}

/** Was gegen das gewählte Angebot spricht: Stand, Kunde, Entscheidung, schon abgerechnet, offene Abschläge */
async function quoteIssues(invoice: Invoice, quoteId: string, lines: InvoiceLine[], q: Db | Tx): Promise<string[]> {
  const issues: string[] = [];
  const [quote] = await q
    .select({ number: schema.quotes.number, status: schema.quotes.status, contactId: schema.quotes.contactId, decision: schema.quotes.decision })
    .from(schema.quotes)
    .where(eq(schema.quotes.id, quoteId));
  if (quote?.status !== "final") issues.push("Das gewählte Angebot ist nicht festgeschrieben");
  else if (quote.contactId !== invoice.contactId) issues.push(`Angebot ${quote.number} gehört zu einem anderen Kunden`);
  else if (quote.decision === "abgelehnt") issues.push(`Angebot ${quote.number} ist als abgelehnt markiert`);
  else {
    // Schon über das Ganze abgerechnet (auch ältere Rechnungen, die nur über quotes.invoice_id verknüpft sind):
    // keine zweite Rechnung, keine weiteren Abschläge
    const [billed] = await q
      .select({ number: schema.invoices.number })
      .from(schema.invoices)
      .where(
        and(
          ne(schema.invoices.id, invoice.id),
          eq(schema.invoices.kind, "rechnung"),
          eq(schema.invoices.status, "final"),
          billsWholeQuote,
          sql`${schema.invoices.id} not in (${cancelledIds})`,
          or(eq(schema.invoices.quoteId, quoteId), sql`${schema.invoices.id} = (select invoice_id from quotes where id = ${quoteId})`),
        ),
      )
      .limit(1);
    if (billed) issues.push(`Angebot ${quote.number} ist schon mit Rechnung ${billed.number} abgerechnet`);
    if (invoice.variant === "schluss") {
      // Festgeschriebene Abschläge dieses Angebots, die keine Schlussrechnung abzieht, müssen hier abgezogen werden;
      // sonst wäre der Auftrag doppelt abgerechnet
      const deducted = new Set(deductionIds(lines));
      for (const a of (await openAbschlaege(invoice.id, q)).filter((a) => a.quoteId === quoteId && !deducted.has(a.id))) {
        issues.push(`Abschlagsrechnung ${a.number} zum Angebot ist noch nicht abgezogen`);
      }
    }
  }
  return issues;
}

/** Was gegen eine Rechnung in Fremdwährung spricht */
function currencyIssues(invoice: Invoice, lines: InvoiceLine[], company: Company): string[] {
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
  if (!invoice.exchangeRate) {
    const month = rateMonth(serviceDate(invoice));
    issues.push(
      month >= rateMonth(today())
        ? `Umrechnungskurs für ${formatRateMonth(month)} noch nicht veröffentlicht; trag einen Kurs von Hand ein oder warte bis nach Monatsende`
        : `Umrechnungskurs für ${invoice.currency} ${formatRateMonth(month)} fehlt`,
    );
  }
  return issues;
}
