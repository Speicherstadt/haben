import { useState } from "react";
import { Field } from "./Field.tsx";
import { type TagChoice, TagPicker } from "./TagPicker.tsx";

/**
 * Feld „Tags“ im Kontaktformular (#2377), unter der Rolle. Die Wahl geht als JSON in einem versteckten Feld mit dem
 * Formular (`kontaktEingaben`); neue Tags entstehen erst beim Speichern. `onGeaendert` meldet, ob die Wahl vom Stand beim
 * Öffnen abweicht, für die Rückfrage beim Verlassen.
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
  const [value, setValue] = useState<string[]>([...initial]);
  return (
    <Field label="Tags" hint="Nur zum Ordnen und Filtern der Kontakte. Enter legt einen neuen Tag an.">
      {(control) => (
        <>
          <TagPicker
            id={control.id}
            aria-describedby={control["aria-describedby"]}
            tags={options}
            value={value}
            onChange={(names) => {
              setValue(names);
              onGeaendert(JSON.stringify(names) !== JSON.stringify(initial));
            }}
          />
          <input type="hidden" name="tags" value={JSON.stringify(value)} />
        </>
      )}
    </Field>
  );
}
