import { useId } from "react";

/**
 * Schalter im Formular, der zwischen Arten mit eigenen Feldern wechselt (Art der Nachricht ans Finanzamt, der Buchung
 * in der manuellen Buchung, der bisherigen Buchhaltung im Umzug): Optionsfelder mit sichtbarem Feldnamen, nebeneinander,
 * am Handy umbrechend (DESIGN.md › Felder, #2112). Chips bleiben den Filtern über Listen. describedBy nennt einen Satz
 * zur gewählten Art.
 */
export function Optionsfelder<T extends string>({
  label,
  options,
  value,
  onChange,
  describedBy,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  describedBy?: string | undefined;
}) {
  const name = useId();
  return (
    <fieldset className="field optionsfelder" aria-describedby={describedBy}>
      <legend>{label}</legend>
      <div className="optionsfelder-reihe">
        {options.map((option) => (
          <label key={option.value} className="checkbox">
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
