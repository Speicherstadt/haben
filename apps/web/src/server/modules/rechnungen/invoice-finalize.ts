import type { Buyer } from "@haben/dokumente";
import { and, asc, eq, inArray } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { UmsatzgrenzeBestaetigung } from "../../../lib/kleinunternehmer.ts";
import { withActor } from "../../db/actor.ts";
import { schema, type Tx } from "../../db/index.ts";
import { melden } from "../webhooks/index.ts";
import { openBooks } from "../buchhaltung/index.ts";
import { ansprechpartnerSnapshot, type Contact, type loadCompany } from "../stammdaten/index.ts";
import { deductionIds, deductionProblems } from "./advance-deductions.ts";
import { advanceProcedure } from "./advance-procedure.ts";
import { withAdvanceVatChange } from "./advance-vat.ts";
import { originalProblem, reductionProblem } from "./correction-checks.ts";
import { applyRateToDraft } from "./draft-rate.ts";
import { draftSeller, invoiceTitle, numberedBuyer } from "./invoice-document.ts";
import { lockDraft } from "./invoice-drafts.ts";
import { correctionRecalculation, storeCorrectionRecalculation } from "./korrektur-neuberechnung.ts";
import { InvoiceError } from "./invoice-error.ts";
import { assertDraftVersion } from "./draft-version.ts";
import { loadReplacement, normalReplacementId, replacementPerformanceDate, replacementProblem } from "./invoice-replacement.ts";
import { kostenstellenFuerBuchung } from "./rechnungs-kostenstellen.ts";
import { erloeseJeKost1 } from "./rechnung-kost1.ts";
import { postInvoice } from "./invoice-replacement-posting.ts";
import { igAdvanceOnDelivery, igDeliveryReportDate } from "./invoice-tax.ts";
import { documentReference, procedureColumns } from "./invoice-finalize-columns.ts";
import { finalizeIssues } from "./invoice-finalize-issues.ts";
import { invoiceTotalsById } from "./invoice-taxes.ts";
import type { Invoice, InvoiceLine } from "./invoices.ts";
import { attachTimesheet } from "./stundennachweis.ts";
import { renderFinal } from "./invoice-finalize-render.ts";
import { assertNumberingCurrent, circleContact, circleFor, customerNumberConflict, documentNumber, peekNumber, takeInvoiceNumber } from "./number-counter.ts";
import { assertQuotesLocked, lockQuotes, quotesTouching, syncQuoteBilling } from "./quote-billing.ts";
import { pruefeProjekt, type ProjektRueckfrage } from "./projekt-rueckfrage.ts";
import { pruefeUmsatzgrenze, type UmsatzStand } from "./umsatzgrenze.ts";
import { textMitVorlage } from "./beleg-platzhalter.ts";
import { storeGeneratedPdf } from "../../erzeugtes-pdf.ts";

type Company = Awaited<ReturnType<typeof loadCompany>>;

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/**
 * Festschreiben: Nummer ziehen, PDF und XML erzeugen, sperren und buchen – alles in einer
 * Transaktion. Schlägt etwas fehl, bleibt der Entwurf ohne Nummer und es entsteht keine Lücke.
 * `umsatzStand` ist der vereinnahmte Umsatz für die Rückfrage zur Kleinunternehmergrenze (`kleinunternehmerStand`).
 * Mit `version` nur der Stand, den die Person gespeichert oder geladen hat (draft-version.ts).
 */
export async function finalizeInvoice(
  actor: string,
  id: string,
  umsatzStand: UmsatzStand,
  bestaetigt?: UmsatzgrenzeBestaetigung,
  version?: string,
  projekt?: ProjektRueckfrage,
): Promise<Invoice> {
  return withActor(actor, (tx) => finalizeDraft(tx, id, umsatzStand, bestaetigt, version, projekt));
}

/** Festschreiben in einer laufenden Transaktion; prüft dort, was finalizeIssues meldet. Mit `projekt` die Rückfrage zum Projektbudget */
export async function finalizeDraft(
  tx: Tx,
  id: string,
  umsatzStand: UmsatzStand,
  bestaetigt?: UmsatzgrenzeBestaetigung,
  version?: string,
  projekt?: ProjektRueckfrage,
): Promise<Invoice> {
  // Angebote zuerst (lockQuotes): Die Prüfungen gegen andere Rechnungen desselben Angebots laufen erst unter der Sperre
  const [peek] = await tx.select({ correctsId: schema.invoices.correctsId }).from(schema.invoices).where(eq(schema.invoices.id, id));
  const quoteIds = await lockQuotes(tx, await quotesTouching(tx, [id, peek?.correctsId]));
  let invoice = await lockDraft(tx, id);
  // Vor dem Kurs unten: Der schreibt selbst in den Entwurf
  await assertDraftVersion(tx, "rechnung", id, version, (message) => new InvoiceError(message));
  await assertQuotesLocked(tx, quoteIds, [id, invoice.correctsId]);
  // Inzwischen veröffentlichten Kurs übernehmen, bevor geprüft wird
  if (await applyRateToDraft(tx, invoice)) invoice = await lockDraft(tx, id);
  // Nur bereits festgeschriebene Altabschläge behalten ihr Verfahren; offene Altentwürfe erhalten die neue Vorgabe.
  // Erst mit der Festschreibung speichern, damit die Audit-Kette nicht vor der Nummernkreissperre gehalten wird.
  if (invoice.variant === "abschlag" && invoice.advanceType === null) invoice = { ...invoice, advanceType: "anzahlung" };
  const issues = await finalizeIssues(id, tx);
  if (issues.length > 0) throw new InvoiceError(`Noch nicht bereit: ${issues.join(", ")}.`);
  const company = await openBooks(tx);
  const lines = await tx.select().from(schema.invoiceLines).where(eq(schema.invoiceLines.invoiceId, id)).orderBy(asc(schema.invoiceLines.position));
  const [contact] = await tx.select().from(schema.contacts).where(eq(schema.contacts.id, invoice.contactId!));

  const { corrects, replacement, prepared } = await prepareReferences(tx, invoice, lines, company);
  invoice = prepared;
  // Korrektur: Steuer aus dem Gesamtstand, wie er unter der Sperre der Rechnung jetzt ist (#2079)
  const recalculated = await correctionRecalculation(tx, invoice, lines);
  if (invoice.advanceAccounting === "deferred" && invoice.kind === "rechnung" && invoice.variant === "schluss") {
    const performed = invoice.serviceTo ?? invoice.serviceFrom ?? invoice.issueDate;
    if (performed > invoice.issueDate) throw new InvoiceError("Das Leistungsdatum der Schlussrechnung liegt nach dem Rechnungsdatum.");
  }

  // Nummer nur lesen (Sperre des Nummernkreises), PDF und XML erzeugen, erst dann schreiben: Bis zum ersten Schreiben
  // mit Audit-Eintrag ist die Hash-Kette frei, andere Schreibvorgänge warten nicht auf das Rendern (number-counter.ts).
  // Der Kreis ist der des Kunden, wenn der Zähler je Kunde kreist; Storno und Korrektur nummerieren wie eine neue
  // Rechnung im Kreis, den die Einstellung beim Festschreiben ergibt — nicht im Kreis des Originals (#1426).
  const circle = await circleFor(tx, "rechnung", invoice.issueDate);
  const numberContactId = circleContact(company.invoiceCounterPerCustomer, invoice.contactId!);
  // Storno/Korrektur: Anschrift des Originals. {KUNDENNR} ist im gemeinsamen Kreis die Nummer des Originals, solange
  // sie taugt, sonst die heutige; im Kundenkreis muss sie zum Kreis gehören und ist die des Kontakts (#1426).
  const seller = await draftSeller(tx, company, invoice);
  const buyer = await buyerForFinalization(tx, company, invoice, corrects, contact!, numberContactId);
  const counter = await peekNumber(tx, "rechnung", circle, numberContactId);
  const number = await documentNumber(tx, "rechnung", company.invoiceNumberFormat, invoice.issueDate, counter, buyer.kundennummer);
  const totals = recalculated?.totals ?? (await invoiceTotalsById([id], tx)).get(id)!;
  const { positionen, waehrung } = await kostenstellenFuerBuchung(tx, invoice, lines, totals, replacement, corrects, recalculated);
  await pruefeUmsatzgrenze(tx, invoice, totals.net, company, umsatzStand, bestaetigt);
  await pruefeProjekt(tx, invoice, totals.net, projekt);
  const { doc, rendered, nachweis } = await renderFinal(tx, invoice, lines, recalculated, totals, {
    seller,
    buyer,
    number,
    reference: documentReference(corrects ?? replacement),
    company,
  });
  // Das PDF liegt im Dokumentenspeicher, bevor etwas geschrieben wird; die Zeile trägt nur seinen SHA-256 (#2835)
  const pdfSha256 = await storeGeneratedPdf(tx, rendered.pdf);
  const now = new Date();

  if (recalculated) await storeCorrectionRecalculation(tx, invoice, corrects!, recalculated);
  await takeInvoiceNumber(tx, circle, counter, number, numberContactId);
  const used = { format: company.invoiceNumberFormat, date: invoice.issueDate, year: circle, contactId: numberContactId };
  await assertNumberingCurrent(tx, "rechnung", used, invoice.contactId!);
  // Vor dem Statuswechsel: danach sperrt die Datenbank die Anhänge (invoice_attachments_locked)
  await attachTimesheet(tx, id, nachweis);
  const [finalized] = await withAdvanceVatChange(
    tx,
    id,
    () =>
      tx
        .update(schema.invoices)
        .set({
          status: "final",
          ...procedureColumns(invoice),
          number,
          numberYear: circle,
          numberCounter: counter,
          numberContactId,
          contactVersion: contact!.version,
          seller,
          // Ab hier gilt die Kopie des Zahlungskontos im Verkäufer; ohne Verweis lässt sich das Konto löschen (#1887)
          bankverbindungId: null,
          buyer,
          net: totals.net,
          tax: totals.tax,
          gross: totals.gross,
          // Ab hier fest: der Tag, an dem die Leistung ausgeführt wurde (#694)
          serviceDate: invoice.serviceDate,
          igDeliveryReportDate: invoice.igDeliveryReportDate,
          igAdvanceOnDelivery: invoice.igAdvanceOnDelivery,
          ...textMitVorlage(invoice, doc),
          pdfSha256,
          xml: rendered.xml,
          xmlSha256: sha256(rendered.xml),
          lockedAt: now,
          updatedAt: now,
        })
        .where(eq(schema.invoices.id, id))
        .returning(),
    erloeseJeKost1(positionen, totals.taxes, waehrung),
  );

  await postInvoice(tx, invoice, totals, company, corrects, `${invoiceTitle(invoice)} ${number} · ${buyer.name}`, positionen, waehrung);
  // Festgeschrieben bzw. storniert: welche Rechnung das Angebot abrechnet, kann sich damit ändern
  await syncQuoteBilling(tx, quoteIds);
  await melden(tx, "rechnung.festgeschrieben", id);

  return finalized!;
}

/** Käufer für Nummer und Beleg plus die Eindeutigkeit der Kundennummer für neue Belege im Kundenkreis (#1426) */
async function buyerForFinalization(
  tx: Tx,
  company: Company,
  invoice: Invoice,
  corrects: Invoice | undefined,
  contact: Contact,
  numberContactId: string | null,
): Promise<Buyer> {
  const buyer = numberedBuyer(
    corrects?.buyer ?? null,
    contact,
    await ansprechpartnerSnapshot(tx, invoice.contactPersonId),
    company.invoiceNumberFormat,
    numberContactId !== null,
  );
  // Storno und Korrektur bleiben immer möglich (GoBD), auch wenn die Kundennummer inzwischen zweimal vorkommt;
  // die Eindeutigkeit zählt nur für neue Belege im Kundenkreis
  if (!corrects && numberContactId !== null) {
    const conflict = await customerNumberConflict(tx, contact);
    if (conflict) throw new InvoiceError(`Die Kundennummer ${contact.kundennummer} hat auch „${conflict}“; mit Zähler je Kunde muss sie eindeutig sein.`);
  }
  return buyer;
}

/**
 * Nach dem Sperren Original, Ersatzbezug und Abschläge erneut prüfen. Eine andere Rechnung kann seit
 * finalizeIssues festgeschrieben worden sein. Der eingefrorene Leistungstag bestimmt beim Soll die Periode (#694).
 */
async function prepareReferences(tx: Tx, invoice: Invoice, lines: InvoiceLine[], company: Awaited<ReturnType<typeof openBooks>>) {
  const deducts = deductionIds(lines);
  const replacedId = normalReplacementId(invoice);
  const referenced = [...deducts, invoice.correctsId, replacedId].filter((id): id is string => Boolean(id));
  if (referenced.length > 0) {
    await tx
      .select({ id: schema.invoices.id })
      .from(schema.invoices)
      .where(inArray(schema.invoices.id, referenced))
      .orderBy(asc(schema.invoices.id))
      .for("update");
  }
  let corrects: Invoice | undefined;
  if (invoice.correctsId) {
    [corrects] = await tx.select().from(schema.invoices).where(eq(schema.invoices.id, invoice.correctsId));
    const problem = corrects
      ? ((await originalProblem(corrects, tx, invoice)) ?? (await reductionProblem(invoice, corrects, tx)))
      : "Die korrigierte Rechnung fehlt";
    if (problem) throw new InvoiceError(`${problem}.`);
  }
  if (invoice.kind === "rechnung" && deducts.length > 0) {
    const { problems } = await deductionProblems(
      invoice.id,
      { contactId: invoice.contactId, deducts, taxTreatment: invoice.taxTreatment, taxDetails: invoice.taxDetails, currency: invoice.currency },
      tx,
    );
    if (problems.length > 0) throw new InvoiceError(`${problems.join(", ")}.`);
  }
  const replacement = await loadReplacement(invoice, tx);
  if (replacedId) {
    // Eine parallele Zuordnung einer Erstattung darf nach der Prüfung keinen weiteren Geldfluss an diesem Storno anlegen.
    await tx
      .select({ id: schema.invoices.id })
      .from(schema.invoices)
      .where(and(eq(schema.invoices.correctsId, replacedId), eq(schema.invoices.kind, "storno"), eq(schema.invoices.status, "final")))
      .for("update");
    const problem = await replacementProblem(invoice, replacement, tx);
    if (problem) throw new InvoiceError(`${problem}.`);
  }
  const procedure = replacement
    ? { advanceAccounting: replacement.advanceAccounting, replacesInvoiceId: replacement.id }
    : await advanceProcedure(invoice, lines, company, tx);
  const prepared = { ...invoice, ...procedure, serviceDate: replacementPerformanceDate(invoice, replacement) };
  prepared.igAdvanceOnDelivery = igAdvanceOnDelivery(prepared, company.rechtsform, corrects);
  prepared.igDeliveryReportDate = replacement ? replacement.igDeliveryReportDate : igDeliveryReportDate(prepared, corrects);
  return { corrects, replacement, prepared };
}
