import { useState } from "react";
import { DatumFeld } from "../DatumFeld.tsx";
import { Field } from "../Field.tsx";

/** Teilnahme am One-Stop-Shop (#3657): Erst damit bietet die Rechnung die Umsatzsteuer des Verbrauchslands an (ossTeilnahmeProblem) */
export function OneStopShop({ ossSeit, ossOhneSchwelle }: { ossSeit: string | null; ossOhneSchwelle: boolean }) {
  const [seit, setSeit] = useState(ossSeit ?? "");
  // Hier gehalten: Ohne Datum verschwindet das Kästchen, die Wahl soll bleiben
  const [verzicht, setVerzicht] = useState(ossOhneSchwelle);
  return (
    <>
      <div className="form-row cols-2">
        <Field
          label="Teilnahme am One-Stop-Shop seit"
          hint="Damit meldest du die Umsatzsteuer für Privatkunden in allen anderen EU-Ländern gesammelt beim Bundeszentralamt für Steuern (BZSt). Trag den Tag aus seiner Bestätigung ein, meist ein Quartalsbeginn. Leer: keine Teilnahme."
        >
          {(control) => <DatumFeld {...control} name="ossSeit" value={seit} onChange={setSeit} min="2021-07-01" />}
        </Field>
      </div>
      {seit !== "" && (
        <div className="checkbox-hinted">
          <label className="checkbox">
            <input
              type="checkbox"
              name="ossOhneSchwelle"
              checked={verzicht}
              onChange={(event) => setVerzicht(event.target.checked)}
              aria-describedby="oss-ohne-schwelle-hint"
            />
            <span>Steuer des Kundenlands auch unter 10.000 €</span>
          </label>
          <span id="oss-ohne-schwelle-hint" className="field-hint">
            Nur nach einem Verzicht auf die Schwelle; schon die Anmeldung unter 10.000 € gilt als Verzicht und bindet zwei Kalenderjahre (§ 3a Abs. 5, § 3c Abs.
            4 UStG).
          </span>
        </div>
      )}
    </>
  );
}
