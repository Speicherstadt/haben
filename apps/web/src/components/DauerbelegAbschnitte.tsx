import type { PlaceholderGroup } from "../lib/placeholders.ts";
import { Accordion, useAbschnitteHalten } from "./Accordion.tsx";
import type { TeilProps } from "./DauerbelegTeile.tsx";
import { Field } from "./Field.tsx";
import { type Aufklappen, EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { asCombobox, PlaceholderField } from "./PlaceholderField.tsx";

// Unter den Positionen des Dauerbelegs, was selten gebraucht wird (DESIGN.md, Beleg-Editoren): eingeklappt, das Gesetzte
// hinter dem Titel. Offen oder zu hält DauerbelegForm (useAbschnitte), damit ein Fehler an einem Feld darin aufklappt.

export type DauerbelegAbschnitt = "ustid" | "nummer" | "notiz";

/** Anker-IDs der Überschriften; über sie findet der Fokus den Abschnitt eines Felds mit Fehler */
export const DAUERBELEG_ABSCHNITT_ID: Record<DauerbelegAbschnitt, string> = {
  ustid: "dauerbeleg-ustid",
  nummer: "dauerbeleg-nummer",
  notiz: "dauerbeleg-notiz",
};

/** Die Felder je Abschnitt: Schlüssel der Prüfung im Browser und Namen am Fehler des Servers */
export const DAUERBELEG_FELDER: Record<DauerbelegAbschnitt, RegExp> = {
  ustid: /^supplierUstId$/,
  nummer: /^reference$/,
  notiz: /^note$/,
};

/** Erste Zeile der Notiz für die Überschrift; die volle steht im Feld */
const ersteZeile = (text: string) => text.trim().split("\n")[0] || undefined;

export function DauerbelegAbschnitte(
  props: TeilProps & {
    /** Platzhalter für Vertragsnummer und Notiz (dauerbelegPlatzhalter) */
    platzhalter: readonly PlaceholderGroup[];
    abschnitt: (id: DauerbelegAbschnitt) => Aufklappen;
  },
) {
  const { v, set, platzhalter } = props;
  const { abschnitt, nachlauf } = useAbschnitteHalten(props.abschnitt, DAUERBELEG_ABSCHNITT_ID);
  return (
    <Accordion style={nachlauf ? { marginBottom: nachlauf } : undefined}>
      <EinklappAbschnitt titel="USt-IdNr. des Lieferanten" kurz={v.supplierUstId.trim() || undefined} ebene={2} {...abschnitt("ustid")}>
        <Field label="USt-IdNr. des Lieferanten (optional)" hint="Kommt mit der Wahl aus den Kontakten mit.">
          {(control) => (
            <input
              {...control}
              name="supplierUstId"
              value={v.supplierUstId}
              onChange={(e) => set({ supplierUstId: e.target.value })}
              maxLength={20}
              spellCheck={false}
              autoCapitalize="off"
            />
          )}
        </Field>
      </EinklappAbschnitt>
      <EinklappAbschnitt titel="Vertragsnummer" kurz={v.reference.trim() || undefined} ebene={2} {...abschnitt("nummer")}>
        <PlaceholderField
          label="Vertrags- oder Kundennummer (optional)"
          placeholders={platzhalter}
          value={v.reference}
          hint="Steht als Rechnungsnummer an jedem Beleg und hilft im Bankabgleich. Platzhalter setzt Haben mit dem Termin des Belegs ein."
        >
          {(control) => (
            <input {...asCombobox(control)} name="reference" value={v.reference} onChange={(e) => set({ reference: e.target.value })} maxLength={100} />
          )}
        </PlaceholderField>
      </EinklappAbschnitt>
      <EinklappAbschnitt titel="Notiz" kurz={ersteZeile(v.note)} ebene={2} {...abschnitt("notiz")}>
        <PlaceholderField
          label="Notiz an jedem Beleg (optional)"
          placeholders={platzhalter}
          value={v.note}
          hint="Platzhalter setzt Haben mit dem Termin des Belegs ein."
        >
          {(control) => <textarea {...control} name="note" value={v.note} onChange={(e) => set({ note: e.target.value })} maxLength={2000} rows={2} />}
        </PlaceholderField>
      </EinklappAbschnitt>
    </Accordion>
  );
}
