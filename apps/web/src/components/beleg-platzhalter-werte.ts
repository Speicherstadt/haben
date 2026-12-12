import { ANGEBOT_PLATZHALTER, formatCurrency, gruppierteIban, RECHNUNG_PLATZHALTER } from "@haben/core";
import { type PlaceholderGroup, placeholderGroups } from "../lib/placeholders.ts";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

/** Datum wie auf dem Blatt (texts().date in packages/dokumente) */
const datum = (iso: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");

/**
 * Platzhalter für Kopf- und Fußtext mit ihren Werten im Editor, so wie Vorschau und Festschreiben sie setzen
 * (rechnungsWerte und angebotsWerte in server/modules/rechnungen/beleg-platzhalter.ts). Was der Editor nicht kennt, etwa
 * die BIC oder die IBAN ohne gewähltes Zahlungskonto, bleibt ohne Wert; das Menü zeigt dann nur den Namen.
 */
export function belegPlatzhalter(editor: InvoiceEditorModel, firma: string | null): PlaceholderGroup[] {
  const { quote, serviceFrom: von, serviceTo: bis } = editor;
  const konto = editor.bankverbindungen.find((b) => b.id === editor.bankverbindungId);
  const values: Record<string, string | undefined> = {
    art: editor.title,
    nummer: editor.nextNumber,
    datum: datum(editor.issueDate),
    betrag: formatCurrency(editor.previewGross, editor.currencyCode),
    faellig: datum(editor.dueDate),
    gueltig: datum(editor.validUntil),
    leistungszeitraum: von && bis && von !== bis ? `${datum(von)} – ${datum(bis)}` : datum(von || bis),
    kunde: editor.contact?.name ?? "",
    firma: firma ?? undefined,
    iban: konto ? gruppierteIban(konto.iban) : undefined,
  };
  return placeholderGroups(quote ? ANGEBOT_PLATZHALTER : RECHNUNG_PLATZHALTER, values);
}
