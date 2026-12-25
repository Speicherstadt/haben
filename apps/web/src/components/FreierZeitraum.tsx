import type { Zeitraum } from "@haben/core";
import { useState } from "react";
import { ERSTES_DATUM, freierZeitraumFehler, LETZTES_DATUM } from "../lib/jahre.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";

/** Von und Bis unter dem Seitenkopf, wenn dort „Von–bis“ gewählt ist (BWA, Kunden) */
export function FreierZeitraum({ zeitraum, onChange }: { zeitraum: Zeitraum; onChange: (z: Zeitraum) => void }) {
  const [stand, setStand] = useState(zeitraum);
  const [vorher, setVorher] = useState(zeitraum);
  // Folgt der Adresse, etwa nach „Zurück“; ein `key` baute das Formular neu auf, und der Fokus ginge verloren
  if (vorher.von !== zeitraum.von || vorher.bis !== zeitraum.bis) {
    setVorher(zeitraum);
    setStand(zeitraum);
  }
  const pruefung = useSubmitCheck({ bis: freierZeitraumFehler(stand) }, { feldregeln: true });
  const grenzen = { min: ERSTES_DATUM, max: LETZTES_DATUM, required: true };
  return (
    <form
      noValidate
      ref={pruefung.form}
      className="card form-row cols-3 align-end"
      aria-label="Freier Zeitraum"
      onSubmit={(e) => {
        e.preventDefault();
        if (pruefung.check()) onChange(stand);
      }}
    >
      <Field label="Von">{(control) => <DatumFeld {...control} {...grenzen} value={stand.von} onChange={(von) => setStand({ ...stand, von })} />}</Field>
      <Field label="Bis" error={pruefung.error("bis")}>
        {(control) => <DatumFeld {...control} {...grenzen} value={stand.bis} onChange={(bis) => setStand({ ...stand, bis })} />}
      </Field>
      <div>
        <button type="submit" className="btn">
          Anzeigen
        </button>
      </div>
    </form>
  );
}
