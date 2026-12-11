import {
  type OutgoingTaxDetails,
  outgoingTaxIssues,
  type PaymentMethod,
  type PriceMode,
  invoiceRecurrenceDueDate,
  invoiceRecurrenceSchedule,
  isInvoiceRecurrence,
  isRecurrence,
  isRecurringCalendarDate,
  RECURRING_CALENDAR_ERROR,
  RECURRING_DUE_DATE_ERROR,
  type ServicePeriodMode,
  section4Note,
  fixedRate,
  TAX_TREATMENTS,
  type TaxTreatment,
  lineAmount,
} from "@haben/core";
import { type FormEvent, useState } from "react";
import { positionenFehler } from "../lib/editor-lines.ts";
import type { InvoiceFormat } from "../lib/invoice.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import type { ContactChoice } from "./ContactCombobox.tsx";
import { NewContactDialog } from "./NewContactDialog.tsx";
import { PropertyRetentionField } from "./PropertyRetentionField.tsx";
import {
  type FormState,
  RecurringBasics,
  RecurringPayment,
  RecurringPreview,
  RecurringRunMode,
  RecurringSchedule,
  RecurringTax,
} from "./RecurringFormParts.tsx";
import { type LineState, lineState, parseLine, RecurringPositions, type RecurringLine } from "./RecurringLines.tsx";
import { TextBlockField, type TextBlockOption } from "./TextBlockField.tsx";

export type RecurringValues = {
  name: string;
  active: boolean;
  contactId: string;
  format: InvoiceFormat;
  paymentTermDays: number;
  intro: string;
  note: string;
  propertyRetention: boolean;
  /** Gegliederte Positionsnummern 1, 2.1, 2.2 (#2259) */
  groupedNumbering: boolean;
  taxTreatment: TaxTreatment;
  exemptionReason: string;
  taxDetails: OutgoingTaxDetails | null;
  priceMode: PriceMode;
  lines: RecurringLine[];
  recurrence: string;
  nextDate: string;
  endDate: string | null;
  servicePeriod: ServicePeriodMode;
  mode: "entwurf" | "festschreiben";
  sendByMail: boolean;
  /** Überweisung oder Lastschrift (#445); das Mandat wählt jeder Lauf selbst */
  paymentMethod: PaymentMethod;
};

/** Formular für eine Vorlage; Platzhalter wie {monat} werden in der Vorschau ersetzt */
export function RecurringForm({
  initial,
  contacts,
  textBlocks = [],
  units = [],
  kleinunternehmer,
  busy,
  submitLabel,
  onSubmit,
}: {
  initial: RecurringValues;
  /** Nur Kunden stehen zur Auswahl; der gewählte bleibt sichtbar */
  contacts: ContactChoice[];
  /** Kopf- und Fußtexte zum Einfügen */
  textBlocks?: TextBlockOption[];
  /** Eigene Einheiten (#748) neben den festen */
  units?: readonly string[];
  kleinunternehmer: boolean;
  busy: boolean;
  submitLabel: string;
  onSubmit: (values: RecurringValues) => void;
}) {
  const [v, setV] = useState<FormState>(() => formState(initial));
  const set = (patch: Partial<FormState>) => setV((prev) => ({ ...prev, ...patch }));
  /** Getippter Name, wenn der Dialog für einen neuen Kunden offen ist; null = geschlossen */
  const [newContactName, setNewContactName] = useState<string | null>(null);
  const [lines, setLines] = useState<LineState[]>(() => initial.lines.map(lineState));

  const treatment = TAX_TREATMENTS[v.taxTreatment];
  /** Nur 0 % je Position, ohne Auswahl */
  const zeroRateOnly = fixedRate(v.taxTreatment) === 0;
  /** Bruttopreise nur mit Steuerausweis */
  const grossPrices = treatment.showsVat && v.priceMode === "brutto";
  const amountLabel = grossPrices ? "Brutto" : "Netto";
  const parsed = lines.map((line) => parseLine(line, zeroRateOnly));
  const taxNote = v.taxTreatment === "steuerfrei" ? (section4Note(v.taxDetails?.exemption) ?? v.exemptionReason) : v.exemptionReason;
  const { recurrence, schedule, fehler } = recurringScheduleState(v, lines, kleinunternehmer, taxNote);
  const valid = parsed.length > 0 && parsed.every((l) => l.valid) && Object.values(fehler).every((e) => e === null);
  const { form, error, check } = useSubmitCheck(fehler);
  // Nach einem Fehler beim Speichern steht der Fokus wieder im gesperrten Feld
  useFokusNachSperre(busy);

  const period = schedule?.period ?? null;
  const reference = schedule && !fehler.term ? (period ?? { from: v.nextDate, to: v.nextDate }) : null;
  const sum = parsed.reduce((s, l) => s + (l.valid ? lineAmount(l.quantity, l.unitPrice) : 0), 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!check() || !valid || recurrence === null) return;
    const { interval: _interval, intervalCount: _count, ...values } = v;
    onSubmit({
      ...values,
      recurrence,
      name: v.name.trim(),
      paymentTermDays: Number(v.paymentTermDays),
      exemptionReason: treatment.note === null ? "" : taxNote,
      priceMode: grossPrices ? "brutto" : "netto",
      lines: parsed.map(({ valid: _valid, ...line }) => line),
      endDate: v.endDate || null,
      sendByMail: v.mode === "festschreiben" && v.sendByMail,
    });
  }

  const textBlock = (label: string, kind: "kopf" | "fuss", value: string, field: "intro" | "note") => (
    <TextBlockField label={label} kind={kind} value={value} onChange={(text) => set({ [field]: text })} blocks={textBlocks} contactId={v.contactId || null} />
  );

  return (
    <>
      <form ref={form} className="stack" onSubmit={submit} noValidate>
        {/* Gesperrt, solange gespeichert wird: Danach baut die Seite das Formular mit dem neuen `updatedAt` im `key` neu auf,
            und was man bis dahin tippt, ginge verloren (#1793) */}
        <fieldset className="stack fieldset-plain" disabled={busy}>
          <section className="card form-card" aria-label="Vorlage">
            <RecurringBasics v={v} set={set} error={error} contacts={contacts} onCreateContact={setNewContactName} />
            <RecurringSchedule v={v} set={set} error={error} intervalProblem={fehler.recurrence ?? null} />
            <div className="form-section" role="group" aria-labelledby="recurring-invoice">
              <h2 id="recurring-invoice">Rechnung</h2>
              <RecurringPayment v={v} set={set} error={error} />
              <RecurringTax v={v} set={set} error={error} kleinunternehmer={kleinunternehmer} />
            </div>
            <RecurringRunMode v={v} set={set} />
          </section>

          <RecurringPositions
            lines={lines}
            setLines={setLines}
            parsed={parsed}
            special={zeroRateOnly}
            amountLabel={amountLabel}
            units={units}
            error={error}
            grouped={v.groupedNumbering}
            setGrouped={(groupedNumbering) => set({ groupedNumbering })}
            kopf={textBlock("Einleitung über den Positionen (optional)", "kopf", v.intro, "intro")}
            fuss={
              <>
                {textBlock("Hinweis auf der Rechnung (optional)", "fuss", v.note, "note")}
                <PropertyRetentionField checked={v.propertyRetention} onChange={(propertyRetention) => set({ propertyRetention })} />
              </>
            }
          />

          {reference && (
            <RecurringPreview
              nextDate={v.nextDate}
              period={period}
              reference={reference}
              amountLabel={amountLabel}
              sum={sum}
              parsed={parsed}
              taxTreatment={v.taxTreatment}
              taxNote={taxNote}
            />
          )}
        </fieldset>

        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {submitLabel}
          </button>
        </div>
      </form>
      <NewContactDialog
        rolle="kunde"
        name={newContactName}
        onSaved={(saved) => set({ contactId: saved.id })}
        onPickExisting={(contactId) => set({ contactId })}
        onClose={() => setNewContactName(null)}
      />
    </>
  );
}

/** Stand zum Bearbeiten aus den gespeicherten Werten; die Positionen führt das Formular getrennt */
function formState({ lines: _lines, recurrence, ...values }: RecurringValues): FormState {
  const preset = isRecurrence(recurrence);
  return {
    ...values,
    paymentTermDays: String(values.paymentTermDays),
    endDate: values.endDate ?? "",
    taxDetails: values.taxDetails ?? null,
    interval: preset ? recurrence : recurrence.endsWith("Y") ? "years" : "months",
    intervalCount: preset ? "" : recurrence.slice(1, -1),
  };
}

function formRecurrence({ interval, intervalCount }: FormState): string | null {
  if (isRecurrence(interval)) return interval;
  if (!/^[0-9]+$/.test(intervalCount)) return null;
  const value = `P${Number(intervalCount)}${interval === "years" ? "Y" : "M"}`;
  return isInvoiceRecurrence(value) ? value : null;
}

/** Fehler je Feld für die Prüfung beim Speichern; null, wo alles stimmt */
function recurringErrors(v: FormState, lines: LineState[], taxIssues: string[], taxNote: string): Record<string, string | null> {
  const term = Number(v.paymentTermDays);
  const validDate = isRecurringCalendarDate(v.nextDate);
  const validTerm = Number.isInteger(term) && term >= 0 && term <= 120;
  const calendarDateError = (feld: string) => `${feld} muss zwischen dem 01.01.0001 und dem 31.12.9999 liegen.`;
  return {
    ...positionenFehler(lines),
    name: v.name.trim() === "" ? "Bezeichnung fehlt." : null,
    contact: v.contactId === "" ? "Kunde fehlt." : null,
    nextDate: validDate ? null : v.nextDate ? calendarDateError("Nächste Rechnung am") : "Nächste Rechnung am fehlt.",
    endDate: !v.endDate
      ? null
      : !isRecurringCalendarDate(v.endDate)
        ? calendarDateError("Endet nach dem")
        : v.endDate < v.nextDate
          ? "Endet nach dem darf nicht vor der nächsten Rechnung liegen."
          : null,
    term: !validTerm
      ? "Zahlungsziel in Tagen muss eine ganze Zahl zwischen 0 und 120 sein."
      : validDate && !invoiceRecurrenceDueDate(v.nextDate, term, null)
        ? RECURRING_DUE_DATE_ERROR
        : null,
    tax: taxIssues[0] ?? null,
    exemption: v.taxTreatment === "steuerfrei" && !taxNote.trim() ? "Hinweis zur Steuerbefreiung fehlt." : null,
  };
}

/** Fehler der Anzahl bei „Alle X Monate/Jahre“; die Grenzen sind die von INVOICE_RECURRENCE_PATTERN (bis 9999-12) */
function anzahlFehler(v: FormState): string {
  const feld = v.interval === "years" ? "Anzahl Jahre" : "Anzahl Monate";
  if (v.intervalCount.trim() === "") return `${feld} fehlt.`;
  return `${feld} muss eine ganze Zahl zwischen 1 und ${v.interval === "years" ? "9.998" : "119.987"} sein.`;
}

/** Intervall, Terminvorschau und zugehörige Feldfehler der Vorlage */
function recurringScheduleState(v: FormState, lines: LineState[], kleinunternehmer: boolean, taxNote: string) {
  const recurrence = formRecurrence(v);
  const validDate = isRecurringCalendarDate(v.nextDate);
  const schedule = recurrence && validDate ? invoiceRecurrenceSchedule(v.nextDate, recurrence, v.servicePeriod) : null;
  const fehler: Record<string, string | null> = {
    ...recurringErrors(v, lines, outgoingTaxIssues(v.taxTreatment, v.taxDetails, kleinunternehmer), taxNote),
    recurrence: recurrence === null ? anzahlFehler(v) : validDate && !schedule?.nextDate ? RECURRING_CALENDAR_ERROR : null,
  };
  return { recurrence, schedule, fehler };
}
