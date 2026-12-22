import { useState } from "react";
import { Field } from "./Field.tsx";
import { sameTagSet } from "../lib/tag-combobox.ts";
import { type TagChoice, TagCombobox } from "./TagCombobox.tsx";

/**
 * Feld „Tags“ im Kontaktformular (#2377), unter der Rolle. Die Wahl geht als JSON in einem versteckten Feld mit dem
 * Formular (`kontaktEingaben`); neue Tags entstehen erst beim Speichern. Das Feld steht nur da, wenn jemand die Tags hier
 * geändert hat: Sonst stellte ein lange offenes Formular beim Speichern einer Adresse Tags wieder her, die
 * inzwischen umbenannt, zusammengeführt oder gelöscht wurden. Lädt die Seite nur neu, folgt das unberührte Feld ihr. `onGeaendert` meldet dasselbe für die Rückfrage beim Verlassen.
 */
export function ContactTagsField({
  options,
  initial,
  onGeaendert,
}: {
  options: readonly TagChoice[];
  initial: readonly string[];
  onGeaendert: (geaendert: boolean) => void;
}) {
  /** Die eigene Wahl; null, solange sie dem gespeicherten Stand gleicht, auch nach einer zurückgenommenen Änderung */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const value = chosen ?? initial;
  return (
    <Field label="Tags" hint="Nur zum Ordnen und Filtern der Kontakte. Enter wählt einen Treffer oder legt einen neuen Tag an.">
      {(control) => (
        <>
          <TagCombobox
            id={control.id}
            aria-describedby={control["aria-describedby"]}
            tags={options}
            value={value}
            onChange={(names) => {
              const changed = !sameTagSet(names, initial);
              setChosen(changed ? names : null);
              onGeaendert(changed);
            }}
          />
          {!sameTagSet(value, initial) && <input type="hidden" name="tags" value={JSON.stringify(value)} />}
        </>
      )}
    </Field>
  );
}
