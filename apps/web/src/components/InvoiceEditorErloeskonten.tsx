import { useState } from "react";
import { erloeskontoEltern } from "../lib/erloeskonten.ts";
import { EigenesKontoWahl } from "./EigenesKontoWahl.tsx";
import { EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { positionNumbers } from "./QuoteLines.tsx";
import type { InvoiceEditorModel } from "./use-invoice-editor.ts";

/** Eigenes Erlöskonto je Position (#1281); ohne ein wählbares Konto steht der Abschnitt nicht da */
export function InvoiceEditorErloeskonten({ editor }: { editor: InvoiceEditorModel }) {
  const [offen, setOffen] = useState(false);
  const { quote, replaces, lines, parsed, erloeskonten, groupedNumbering } = editor;
  const nummern = positionNumbers(lines, false, groupedNumbering);
  const felder = lines.flatMap((line, i) => {
    const eltern = erloeskontoEltern(editor, line.taxRate);
    const value = parsed[i]!.ownAccountId ?? "";
    const wahl = erloeskonten.some((k) => k.parentCategory === eltern && (!k.archived || k.id === value));
    return eltern && wahl ? [{ line, eltern, value, nummer: nummern[i] }] : [];
  });
  if (quote || felder.length === 0) return null;
  const gewaehlt = felder.filter(({ value }) => value).length;

  return (
    <EinklappAbschnitt
      id="rechnungs-erloeskonten"
      titel="Erlöskonten"
      kurz={gewaehlt ? `${gewaehlt} von ${felder.length} Positionen` : undefined}
      offen={offen}
      onOffen={setOffen}
    >
      <p className="field-hint" style={{ margin: 0 }}>
        Wähle ein eigenes Erlöskonto, wenn eine Position getrennt gebucht werden soll. Umsatzsteuer und EÜR ändern sich dadurch nicht.
      </p>
      <div className="form-row cols-2">
        {felder.map(({ line, eltern, value, nummer }) => (
          <EigenesKontoWahl
            key={line.key}
            label={`Erlöskonto Position ${nummer}`}
            leer="Standardkonto"
            hint={null}
            accounts={erloeskonten}
            category={eltern}
            value={value}
            disabled={Boolean(replaces)}
            onChange={(id) => editor.updateLine(line.key, { ownAccountId: id || null })}
          />
        ))}
      </div>
    </EinklappAbschnitt>
  );
}
