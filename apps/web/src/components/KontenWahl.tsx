import { useId } from "react";

/** Ein Konto zur Wahl; `gesperrt` nennt den Grund, warum es nicht wählbar ist */
export type WahlKonto = { key: string; name: string; iban: string; gesperrt?: string | null };

/**
 * Die Konten, die die Bank beim Verbinden meldet, über FinTS (#1410) oder Enable Banking (#2168): Nur die angehakten
 * übernimmt Haben. Ein nicht wählbares Konto steht ausgegraut da, der Grund darunter (DESIGN.md, Auswahl im Dialog).
 */
export function KontenWahl({
  legend = "Konten",
  konten,
  auswahl,
  setAuswahl,
  fehler,
}: {
  legend?: string;
  konten: readonly WahlKonto[];
  auswahl: string[];
  setAuswahl: (auswahl: string[]) => void;
  fehler: string | undefined;
}) {
  const id = useId();
  return (
    <fieldset className="choice-group" aria-describedby={`${id}-hinweis`}>
      <legend>{legend}</legend>
      <p id={`${id}-hinweis`} className="field-hint" style={{ margin: 0 }}>
        Nur die angehakten Konten legt Haben an und ruft ihre Umsätze ab.
      </p>
      {konten.map((k, i) => {
        const grund = k.gesperrt ? `${id}-${i}-grund` : null;
        const beschreibung = [fehler && `${id}-fehler`, grund].filter(Boolean).join(" ");
        return (
          <div key={k.key} className="checkbox-hinted" data-gesperrt={grund ? "" : undefined}>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={!k.gesperrt && auswahl.includes(k.key)}
                disabled={Boolean(k.gesperrt)}
                onChange={(e) => setAuswahl(e.target.checked ? [...auswahl, k.key] : auswahl.filter((key) => key !== k.key))}
                aria-invalid={fehler ? true : undefined}
                aria-describedby={beschreibung || undefined}
              />
              <span>
                {k.name} …{k.iban.slice(-4)}
              </span>
            </label>
            {grund && (
              <span id={grund} className="field-hint">
                {k.gesperrt}
              </span>
            )}
          </div>
        );
      })}
      {fehler && (
        <span id={`${id}-fehler`} className="field-error">
          {fehler}
        </span>
      )}
    </fieldset>
  );
}
