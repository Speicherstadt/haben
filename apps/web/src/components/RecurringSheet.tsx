import { renderRecurringPreview } from "../server/functions/recurring.ts";
import { LastCompleteSheet } from "./LastCompleteSheet.tsx";
import type { RecurringValues } from "./RecurringForm.tsx";
import type { ParsedLine } from "./RecurringLines.tsx";
import { recurringPreviewInput } from "./recurring-preview-input.ts";

/** Blatt der nächsten Rechnung aus der Vorlage (#3829). `werte` ist null, solange Termin, Intervall oder Zahlungsziel nicht stimmen */
export function RecurringSheet({ werte, parsed }: { werte: RecurringValues | null; parsed: readonly ParsedLine[] }) {
  return (
    <LastCompleteSheet
      label="Vorschau der nächsten Rechnung"
      render={renderRecurringPreview}
      input={werte && recurringPreviewInput(werte, parsed)}
      missing="Das Blatt erscheint, sobald Termin, Intervall und Zahlungsziel stimmen."
    />
  );
}
