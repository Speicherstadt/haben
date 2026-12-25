import { cashBookingLabel, type Rechtsform } from "@haben/core";
import { Field } from "../../components/Field.tsx";
import type { Mode } from "./-kasse-hinweis.ts";

const beispiel = (kind: Mode, rechtsform: Rechtsform) => {
  if (kind === "einnahme") return "z. B. Weihnachtsmarkt 28.11., Tagessumme";
  if (kind === "einlage") return "z. B. Wechselgeld";
  if (kind === "entnahme") return "z. B. privater Einkauf";
  return kind === "rechnung" ? "Rechnungsnummer und Kunde" : cashBookingLabel(kind, rechtsform);
};

/**
 * Text einer Kassenbuchung; ohne Rechnung ist er als Notiz der Nachweis und Pflicht. Bei Einlage und Entnahme fragt das Feld
 * nach dem Anlass, freiwillig (#3377). Mit der Pflicht wechselt auch der `key` am Aufruf.
 */
export function NotizFeld({ kind, rechtsform }: { kind: Mode; rechtsform: Rechtsform }) {
  const pflicht = kind === "einnahme";
  const anlass = kind === "einlage" || kind === "entnahme";
  return (
    <Field
      label={pflicht ? "Notiz" : anlass ? "Anlass (optional)" : "Text (optional)"}
      hint={anlass ? "Wofür das Geld ist. Der Anlass steht im Kassenbuch und auf dem Eigenbeleg und lässt sich nach dem Buchen nicht ändern." : undefined}
      style={{ gridColumn: "1 / -1" }}
    >
      {(control) => <input {...control} name="text" maxLength={300} required={pflicht} placeholder={beispiel(kind, rechtsform)} />}
    </Field>
  );
}
