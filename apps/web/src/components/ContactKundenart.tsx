import { KUNDENART_KEYS, KUNDENARTEN, type Kundenart } from "@haben/core";
import { useState } from "react";
import { Field } from "./Field.tsx";
import { Select } from "./Select.tsx";

const OPTIONEN = KUNDENART_KEYS.map((value) => ({ value, label: KUNDENARTEN[value] }));

/** Kundenart (#781), nur bei Kunden; die Auswahl schickt keinen Formularwert, daher das versteckte Feld */
export function ContactKundenart({ initial, onGeaendert }: { initial: Kundenart; onGeaendert: () => void }) {
  const [kundenart, setKundenart] = useState(initial);
  return (
    <>
      <Field label="Kundenart" hint="Privatperson oder Rechtsform des Kunden. Ein Angebot übernimmt sie beim Festschreiben; Haben leitet sie nie selbst ab.">
        {(control) => (
          <Select
            {...control}
            value={kundenart}
            options={OPTIONEN}
            onChange={(value) => {
              setKundenart(value as Kundenart);
              onGeaendert();
            }}
          />
        )}
      </Field>
      <input type="hidden" name="kundenart" value={kundenart} />
    </>
  );
}
