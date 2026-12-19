import { projectWarnings } from "@haben/core";
import { projektHinweisText, projektStandText } from "../lib/projektbudget.ts";
import { Field } from "./Field.tsx";
import { Select } from "./Select.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

/**
 * Projekt der Rechnung in der Karte „Rechnungsdaten“, nur wenn der Kunde Projekte hat. Der Hinweis nennt den Rest des
 * Budgets ohne diese Rechnung und warnt, sobald sie das Budget oder das Ende überschreitet. In Fremdwährung prüft erst das
 * Festschreiben mit dem Euro-Betrag.
 */
export function InvoiceEditorProjekt({ editor }: { editor: InvoiceEditorModel }) {
  const { contactId, currencyCode, editable, issueDate, kind, previewNet, projectId, projekte, serviceFrom, serviceTo, setProjectId, touch } = editor;
  const choices = projekte.filter((p) => p.contactId === contactId);
  if (kind !== "rechnung" || choices.length === 0) return null;
  const chosen = choices.find((p) => p.id === projectId);
  const hinweise = chosen
    ? projectWarnings(
        { budget: chosen.budgetCents, endsOn: chosen.endsOn, used: chosen.used, planned: chosen.planned },
        // In Fremdwährung ist das Netto im Editor kein Euro-Betrag: dann nur das Ende prüfen
        { net: currencyCode === "EUR" ? previewNet : 0, serviceDate: serviceTo || serviceFrom || issueDate },
      )
    : [];
  const hint = chosen ? [projektStandText(chosen), ...hinweise.map(projektHinweisText)].join(" ") : undefined;
  return (
    <Field label="Projekt" hint={hint} announceHint className="ek-projekt">
      {(control) => (
        <Select
          {...control}
          name="projectId"
          value={projectId}
          disabled={!editable}
          options={[{ value: "", label: "Kein Projekt" }, ...choices.map((p) => ({ value: p.id, label: p.archived ? `${p.name} (archiviert)` : p.name }))]}
          onChange={touch(setProjectId)}
        />
      )}
    </Field>
  );
}
