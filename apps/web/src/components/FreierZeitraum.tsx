import type { Zeitraum } from "@haben/core";
import { nachPruefung } from "../lib/felder-pruefen.ts";
import { DatumFeld } from "./DatumFeld.tsx";
import { Field } from "./Field.tsx";

/** Von und bis unter dem Seitenkopf, wenn dort „Von–bis“ gewählt ist (BWA, Kostenstellen) */
export function FreierZeitraum({ zeitraum, onChange }: { zeitraum: Zeitraum; onChange: (z: Zeitraum) => void }) {
  return (
    <form
      noValidate
      className="card form-row cols-3 align-end"
      aria-label="Freier Zeitraum"
      onSubmit={nachPruefung((e) => {
        e.preventDefault();
        const daten = new FormData(e.currentTarget);
        const von = String(daten.get("von"));
        const bis = String(daten.get("bis"));
        if (von && bis && von <= bis) onChange({ von, bis });
      })}
    >
      <Field label="Von">{(control) => <DatumFeld {...control} name="von" defaultValue={zeitraum.von} required />}</Field>
      <Field label="Bis">{(control) => <DatumFeld {...control} name="bis" defaultValue={zeitraum.bis} required />}</Field>
      <div>
        <button type="submit" className="btn">
          Anzeigen
        </button>
      </div>
    </form>
  );
}
