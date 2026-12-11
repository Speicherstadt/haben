import { formatEuro, skontoFristen, type PriceMode } from "@haben/core";
import { useState } from "react";
import { formatDate } from "../lib/format.ts";
import { BankverbindungField } from "./BankverbindungField.tsx";
import { ContactCombobox } from "./ContactCombobox.tsx";
import { ContactPersonField } from "./ContactPersonField.tsx";
import { Field } from "./Field.tsx";
import { OutgoingTaxFields } from "./OutgoingTaxFields.tsx";
import { PaymentMethodFields, PaymentTermField } from "./PaymentMethodFields.tsx";
import { SkontoFields } from "./SkontoFields.tsx";
import { VatTerritoryHint } from "./VatTerritoryHint.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";
import { DatumFeld } from "./DatumFeld.tsx";

// Felder der Karte „Rechnungsdaten“ bzw. „Angebotsdaten“ (InvoiceEditorDetails): Kunde, Daten und Zahlung, Steuer und Preise

/** Kunde, Ansprechpartner und bei Abschlag oder Schlussrechnung das Angebot */
export function InvoiceCustomerFields({ editor, territoryDescription }: { editor: InvoiceEditorModel; territoryDescription: string | undefined }) {
  const {
    chooseContact,
    chooseQuote,
    contactChoices,
    contactId,
    contactPersonId,
    contactPersons,
    customerQuotes,
    editable,
    error,
    kind,
    quoteId,
    setContactPersonId,
    setNewContactName,
    touch,
    variant,
  } = editor;
  return (
    <>
      <Field label="Kunde" error={error("contact")} describedBy={territoryDescription} style={{ gridColumn: "1 / -1" }}>
        {(control) => (
          <ContactCombobox
            {...control}
            rolle="kunde"
            contacts={contactChoices}
            contactId={contactId}
            disabled={!editable}
            onChoose={chooseContact}
            onCreate={setNewContactName}
          />
        )}
      </Field>
      <ContactPersonField persons={contactPersons} contactId={contactId} value={contactPersonId} disabled={!editable} onChange={touch(setContactPersonId)} />
      {kind === "rechnung" && (variant || quoteId) && (
        <Field
          label="Angebot"
          hint={
            contactId
              ? "Die Schlussrechnung zu einem Angebot zieht nur dessen Abschläge ab; auf der Seite des Angebots stehen alle Rechnungen dazu."
              : "Zur Auswahl stehen die festgeschriebenen Angebote des gewählten Empfängers."
          }
          style={{ gridColumn: "1 / -1" }}
        >
          {(control) => (
            <select {...control} value={quoteId} onChange={(e) => chooseQuote(e.target.value)} disabled={!editable}>
              <option value="">Ohne Angebot</option>
              {customerQuotes.map((q) => (
                <option key={q.id} value={q.id}>
                  Angebot {q.number} vom {formatDate(q.issueDate)}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
    </>
  );
}

/** Datum, Gültigkeit oder Zahlungsziel, Zahlungsweg und Skonto */
export function InvoiceDatePaymentFields({ editor }: { editor: InvoiceEditorModel }) {
  const {
    alreadyPaid,
    dueDate,
    error,
    issueDate,
    kind,
    paymentTermDays,
    quote,
    setIssueDate,
    setPaymentTermDays,
    setValidUntil,
    termValid,
    touch,
    validUntil,
    validUntilOk,
  } = editor;
  const [dateInvalid, setDateInvalid] = useState(false);
  const hasDate = Boolean(issueDate) && !dateInvalid;
  return (
    <>
      <Field label={quote ? "Angebotsdatum" : "Rechnungsdatum"} error={error("issueDate")}>
        {(control) => <DatumFeld {...control} value={issueDate} onChange={touch(setIssueDate)} onUngueltig={setDateInvalid} required />}
      </Field>
      {quote ? (
        <Field label="Gültig bis" error={error("validUntil")}>
          {(control) => (
            <DatumFeld {...control} value={validUntil} min={issueDate || undefined} onChange={touch(setValidUntil)} aria-invalid={!validUntilOk} required />
          )}
        </Field>
      ) : alreadyPaid ? null : (
        <PaymentTermField
          value={paymentTermDays}
          dueDate={hasDate ? dueDate : null}
          valid={termValid}
          error={error("term")}
          onChange={touch(setPaymentTermDays)}
        />
      )}
      {kind === "rechnung" && <InvoicePaymentMethod editor={editor} />}
      <InvoiceBankverbindungField editor={editor} />
      {editor.skontoAllowed && (
        <SkontoFields
          id="invoice-skonto"
          rows={editor.skontoRows}
          onChange={touch(editor.setSkontoRows)}
          problem={editor.attempted || editor.skonto.valid ? editor.skontoIssue : null}
          describe={(stufe) => {
            if (!hasDate) return "–";
            const [frist] = skontoFristen([stufe], issueDate, editor.previewGross);
            return frist ? `bis ${formatDate(frist.until)}: ${formatEuro(frist.amount)} Skonto, zu zahlen ${formatEuro(frist.payable)}` : null;
          }}
        />
      )}
    </>
  );
}

function InvoicePaymentMethod({ editor }: { editor: InvoiceEditorModel }) {
  const { paymentMethod, mandateId, mandates, contactId, paidVia, paidOn, error, touch, setPaidVia, setPaidOn, setPaymentMethod, setMandateId } = editor;
  return (
    <PaymentMethodFields
      id="invoice-payment"
      method={paymentMethod}
      mandateId={mandateId}
      mandates={mandates.filter((m) => m.contactId === contactId || m.id === mandateId)}
      contactId={contactId}
      paidVia={paidVia}
      paidOn={paidOn}
      paidViaError={error("paidVia") ?? null}
      paidOnError={error("paidOn") ?? null}
      onPaidVia={touch(setPaidVia)}
      onPaidOn={touch(setPaidOn)}
      onChange={(method, mandate) => {
        touch(setPaymentMethod)(method);
        setMandateId(mandate);
      }}
    />
  );
}

/**
 * Zahlungskonto (#1887) im Angebot und in der Rechnung mit Überweisung; bei Lastschrift gilt das Gläubigerkonto aus den
 * Firmendaten. Ohne weitere Zahlungskonten steht das Feld nicht da (BankverbindungField).
 */
function InvoiceBankverbindungField({ editor }: { editor: InvoiceEditorModel }) {
  const { bankverbindungen, bankverbindungId, editable, kind, paymentMethod, quote, setBankverbindungId, standardIban, touch } = editor;
  if (!quote && !(kind === "rechnung" && paymentMethod === "ueberweisung")) return null;
  return (
    <BankverbindungField
      label="Zahlungskonto"
      bankverbindungen={bankverbindungen}
      standardIban={standardIban}
      value={bankverbindungId}
      disabled={!editable}
      hint={
        quote
          ? "Dein Konto für die Zahlung des Kunden; geht in die Rechnung aus dem Angebot über. Vorgabe ist das bevorzugte Zahlungskonto des Kunden."
          : "Dein Konto, auf das der Kunde zahlt: auf der Rechnung, im GiroCode und in der E-Rechnung (BT-84). Vorgabe ist das bevorzugte Zahlungskonto des Kunden."
      }
      onChange={touch(setBankverbindungId)}
    />
  );
}

/** Umsatzsteuerliche Behandlung und Netto- oder Bruttopreise */
export function InvoiceTaxFields({ editor, territoryDescription }: { editor: InvoiceEditorModel; territoryDescription: string | undefined }) {
  const {
    chooseTreatment,
    contact,
    editable,
    error,
    exemptionReason,
    grossPrices,
    kleinunternehmer,
    kleinunternehmerAmLeistungstag,
    priceMode,
    setExemptionReason,
    setPriceMode,
    setTaxDetails,
    showsVat,
    taxDetails,
    taxTreatment,
    touch,
  } = editor;
  return (
    <>
      {territoryDescription && <VatTerritoryHint id={territoryDescription} country={contact?.land} postalCode={contact?.plz} />}
      <OutgoingTaxFields
        describedBy={territoryDescription}
        treatment={taxTreatment}
        details={taxDetails}
        exemptionReason={exemptionReason}
        kleinunternehmer={kleinunternehmer}
        kleinunternehmerAmLeistungstag={kleinunternehmerAmLeistungstag}
        disabled={!editable}
        error={error("tax")}
        reasonError={error("exemption")}
        onTreatmentChange={chooseTreatment}
        onDetailsChange={touch(setTaxDetails)}
        onReasonChange={touch(setExemptionReason)}
      />
      {showsVat && (
        <Field
          label="Preise"
          hint={
            <>
              {grossPrices
                ? "Endpreise für Verbraucher: Die Umsatzsteuer wird je Steuersatz aus der Summe herausgerechnet."
                : "Üblich zwischen Unternehmen: Die Umsatzsteuer kommt auf die Einzelpreise."}
              {!editable && " Wie in der ursprünglichen Rechnung."}
            </>
          }
          style={{ gridColumn: "1 / -1" }}
        >
          {(control) => (
            <select {...control} value={priceMode} onChange={(e) => touch(setPriceMode)(e.target.value as PriceMode)} disabled={!editable}>
              <option value="netto">Netto, zuzüglich Umsatzsteuer</option>
              <option value="brutto">Brutto, inklusive Umsatzsteuer (Endpreise)</option>
            </select>
          )}
        </Field>
      )}
    </>
  );
}
