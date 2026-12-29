import { formatCurrency, kuendigungsfristText, recurrenceLabel } from "@haben/core";
import { Field } from "./Field.tsx";
import { Summen } from "./InvoiceEditorLines.tsx";
import { Select } from "./Select.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

/** Auswahl mit den üblichen Werten; ein anderer, etwa aus der REST-API, bleibt wählbar */
const mit = <T extends string | number>(werte: readonly T[], aktuell: T | null) => (aktuell === null || werte.includes(aktuell) ? werte : [...werte, aktuell]);

const monate = (n: number) => (n === 1 ? "1 Monat" : `${n} Monate`);

/** Laufende Positionen im Angebot (#4218): ihre Summe je Intervall, dazu freiwillig Mindestlaufzeit und Kündigungsfrist */
export function LaufendeLeistung({ editor }: { editor: InvoiceEditorModel }) {
  const { currencyCode, editable, laufzeit, recurringTotals, setLaufzeit, showsVat, touch } = editor;
  if (!recurringTotals) return null;
  const { recurrence, minTermMonths, noticePeriod } = laufzeit;
  const setze = touch((patch: Partial<typeof laufzeit>) => setLaufzeit((prev) => ({ ...prev, ...patch })));
  return (
    <section className="positionen-laufend" aria-label="Laufende Leistungen">
      <Summen
        geld={(cents) => formatCurrency(cents, currencyCode)}
        netto={recurringTotals.net}
        brutto={recurringTotals.gross}
        steuern={showsVat ? recurringTotals.taxes : null}
        name={`Laufend, ${recurrenceLabel(recurrence)}`}
        hinweis="Wird nach der Annahme zur wiederkehrenden Rechnung"
        rabatt={null}
      />
      {editable && (
        <div className="form-grid">
          <Field label="Intervall">
            {(control) => (
              <Select
                {...control}
                value={recurrence}
                options={mit(["P1M", "P3M", "P6M", "P1Y"], recurrence).map((value) => ({ value, label: recurrenceLabel(value) }))}
                onChange={(value) => setze({ recurrence: value })}
              />
            )}
          </Field>
          <Field label="Mindestlaufzeit">
            {(control) => (
              <Select
                {...control}
                value={String(minTermMonths ?? "")}
                options={[{ value: "", label: "Keine" }, ...mit([3, 6, 12, 24, 36], minTermMonths).map((n) => ({ value: String(n), label: monate(n) }))]}
                onChange={(value) => setze({ minTermMonths: value ? Number(value) : null })}
              />
            )}
          </Field>
          <Field label="Kündigungsfrist">
            {(control) => (
              <Select
                {...control}
                value={noticePeriod ?? ""}
                options={[
                  { value: "", label: "Keine" },
                  ...mit(["P2W", "P4W", "P1M", "P3M"], noticePeriod).map((value) => ({ value, label: kuendigungsfristText(value) })),
                ]}
                onChange={(value) => setze({ noticePeriod: value || null })}
              />
            )}
          </Field>
        </div>
      )}
    </section>
  );
}
