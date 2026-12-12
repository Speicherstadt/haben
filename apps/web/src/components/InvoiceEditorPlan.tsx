import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { ABSCHNITT_ID, planKurz } from "./invoice-editor-abschnitte.ts";
import { PaymentPlanFields } from "./PaymentPlanFields.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

// Zahlungsplan des Angebots, eingeklappt mit der Zahl der Teile in der Überschrift (#2457)

export function InvoiceEditorPlan({ editor }: { editor: InvoiceEditorModel }) {
  const { abschnitt, grossPrices, planAmounts, planInConfirmation, planRows, planTemplates, setPlanInConfirmation, setPlanRows, showsVat, touch } = editor;
  return (
    <div className="card form-card form-card-editor">
      <EinklappAbschnitt id={ABSCHNITT_ID.plan} titel="Zahlungsplan" kurz={planKurz(planRows.length)} ebene={2} {...abschnitt("plan")}>
        <p className="small muted" style={{ margin: 0 }}>
          Optional: in welchen Teilen der Auftrag abgerechnet wird, etwa 30 % bei Auftragserteilung, 40 % bei Lieferung und der Rest mit der Schlussrechnung.
          Der Plan steht im Angebots-PDF; aus jeder Zeile entsteht später mit einem Klick die Abschlagsrechnung.
        </p>
        <PaymentPlanFields
          id="quote-plan"
          rows={planRows}
          onChange={touch(setPlanRows)}
          templates={planTemplates}
          amounts={planAmounts}
          priceMode={grossPrices ? "brutto" : "netto"}
          taxed={showsVat}
        />
        {planRows.length > 0 && (
          <label className="checkbox">
            <input type="checkbox" checked={planInConfirmation} onChange={(e) => touch(setPlanInConfirmation)(e.target.checked)} />
            <span>Zahlungsplan auch in der Auftragsbestätigung</span>
          </label>
        )}
      </EinklappAbschnitt>
    </div>
  );
}
