import { parsePercent, type BasisPoints, type PlanVorgaben as Vorgaben } from "@haben/core";
import { useState } from "react";
import { Field } from "./Field.tsx";

/*
 * Vorgaben für einen neuen Plan (#1611): Regler und Verteilung. Beide stehen in der Adresse, der Server rechnet den Vorschlag neu.
 */

/** Dieselben Grenzen wie beim Speichern: −100 % bis +1.000 % */
export function reglerEingabe(text: string): { regler: BasisPoints; fehler: string | null } {
  const regler = text.trim() === "" ? 0 : parsePercent(text.replace(/^\s*\+/, ""), { negative: true });
  return regler === null || regler < -10_000 || regler > 100_000
    ? { regler: 0, fehler: "Trag Prozent von −100 bis 1000 ein, etwa 5 oder −10." }
    : { regler, fehler: null };
}

/** „5“, „−2,5“ für das Feld, ohne Prozentzeichen */
const alsText = (regler: BasisPoints) =>
  String(regler / 100)
    .replace(".", ",")
    .replace("-", "−");

type Wahl = Pick<Vorgaben, "regler" | "verteilung">;

export function PlanVorgaben({ regler, verteilung, onChange }: Wahl & { onChange: (wahl: Wahl) => void }) {
  return (
    <div className="form-row plan-vorgaben">
      <ReglerFeld regler={regler} onChange={(neu) => onChange({ regler: neu, verteilung })} />
      <Field label="Verteilung auf die Monate">
        {(control) => (
          <select {...control} value={verteilung} onChange={(e) => onChange({ regler, verteilung: e.target.value as Wahl["verteilung"] })}>
            <option value="saisonal">Wie bisher gebucht</option>
            <option value="gleichmaessig">Gleichmäßig</option>
          </select>
        )}
      </Field>
    </div>
  );
}

/** Übernimmt beim Verlassen und mit Enter, nicht bei jeder Ziffer: Jede Änderung rechnet den Vorschlag neu */
function ReglerFeld({ regler, onChange }: { regler: BasisPoints; onChange: (regler: BasisPoints) => void }) {
  const [text, setText] = useState(alsText(regler));
  const [fehler, setFehler] = useState<string | null>(null);
  const [stand, setStand] = useState(regler);
  // Neuer Regler aus der Adresse, auch über „Zurück“: angleichen, ohne das Feld neu aufzubauen
  if (stand !== regler) {
    setStand(regler);
    setText(alsText(regler));
    setFehler(null);
  }
  const uebernehmen = () => {
    const eingabe = reglerEingabe(text);
    setFehler(eingabe.fehler);
    if (!eingabe.fehler && eingabe.regler !== regler) onChange(eingabe.regler);
  };
  return (
    <Field label="Veränderung in %" hint="Gilt für alles Geschätzte; Dauerbelege, Vorlagen, AfA und Zinsen bleiben, wie sie sind" error={fehler}>
      {(control) => (
        <input
          {...control}
          inputMode="text"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={uebernehmen}
          onKeyDown={(e) => e.key === "Enter" && uebernehmen()}
        />
      )}
    </Field>
  );
}
