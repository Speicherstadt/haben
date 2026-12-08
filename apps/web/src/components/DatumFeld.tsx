import { type InputHTMLAttributes, useEffect, useRef, useState } from "react";
import { FieldEnd, FieldIcon, fieldEndStyle } from "./FieldEnd.tsx";

type FeldEigenschaften = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "defaultValue"> & {
  /** Geordnetes Datum (JJJJ-MM-TT); ohne die Eigenschaft ist das Feld unkontrolliert (defaultValue) */
  value?: string;
  defaultValue?: string;
  /** Der neue Wert; nach dem Leeren "" */
  onChange?: (wert: string) => void;
};

/**
 * Eingabefeld für ein Datum (JJJJ-MM-TT), als Kind von `Field` oder mit eigenem `aria-label`.
 * Zeigt, solange ein Wert steht, ein × zum Leeren: Am Handy kann ein einmal gewähltes Datum sonst nicht
 * zurückgesetzt werden, der native Datumswähler kennt dafür keine Aktion (#2472). Pflicht-, gesperrte und
 * schreibgeschützte Felder bleiben ohne das ×.
 */
export function DatumFeld({ value, defaultValue, onChange, required, disabled, readOnly, ...feld }: FeldEigenschaften) {
  const eingabeRef = useRef<HTMLInputElement>(null);
  /** Stand eines unkontrollierten Felds, bis dahin zählt defaultValue */
  const [stand, setStand] = useState<string | null>(null);
  const kontrolliert = value !== undefined;
  const wert = kontrolliert ? value : (stand ?? defaultValue ?? "");
  const leerbar = !required && !disabled && !readOnly;
  const icons = leerbar && wert ? [<FieldIcon key="leeren" label="Datum leeren" icon="close" onClick={leeren} />] : [];

  // form.reset() setzt das Feld zurück, ohne ein Ereignis am Feld auszulösen: Dann zählt wieder defaultValue
  useEffect(() => {
    const formular = eingabeRef.current?.form;
    const zuruecksetzen = () => setStand(null);
    formular?.addEventListener("reset", zuruecksetzen);
    return () => formular?.removeEventListener("reset", zuruecksetzen);
  }, []);

  function leeren() {
    const eingabe = eingabeRef.current;
    if (!eingabe) return;
    // Am Feld selbst mitlöschen, sonst behält der Browser das Datum, bis der neue Stand ankommt
    eingabe.value = "";
    setStand("");
    onChange?.("");
    eingabe.focus();
  }

  return (
    <div className="datumfeld" style={fieldEndStyle(icons)}>
      <input
        {...feld}
        ref={eingabeRef}
        type="date"
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        {...(kontrolliert ? { value } : { defaultValue })}
        onChange={(ereignis) => {
          setStand(ereignis.target.value);
          onChange?.(ereignis.target.value);
        }}
      />
      <FieldEnd icons={icons} />
    </div>
  );
}
