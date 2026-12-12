import { Fragment } from "react";
import { FIRMENFELD, type Firmenfeld } from "../../lib/firmenfelder.ts";

/** Formularfelder je Angabe; bei der Anschrift das erste leere */
const FELDNAMEN: Record<Firmenfeld, string[]> = {
  name: ["name"],
  anschrift: ["strasse", "plz", "ort"],
  bundesland: ["bundesland"],
  steuernummer: ["steuernummer"],
  einkunftsart: ["einkunftsart"],
  taetigkeit: ["taetigkeit"],
};

/** Setzt den Fokus ins erste leere Feld der Angabe; das Formular scrollt es dabei ins Bild */
function insFeld(form: HTMLFormElement | null, feld: Firmenfeld) {
  const felder = FELDNAMEN[feld].flatMap((name) => {
    const element = form?.elements.namedItem(name);
    return element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? [element] : [];
  });
  (felder.find((element) => element.value.trim() === "") ?? felder[0])?.focus();
}

/**
 * Was ELSTER an den Firmendaten noch fehlt, als ein Satz über dem Formular. Jede Angabe springt ins Feld, damit man
 * sie im langen Formular nicht suchen muss; eine Steuernummer, die nicht passt, steht als eigener Satz dahinter.
 */
export function ElsterLuecken({ fehlend, steuernummerFehler }: { fehlend: Firmenfeld[]; steuernummerFehler: string | null }) {
  if (fehlend.length === 0 && !steuernummerFehler) return null;
  return (
    <div className="banner" role="status">
      <span>
        {fehlend.length > 0 && (
          <>
            Für ELSTER {fehlend.length === 1 ? "fehlt" : "fehlen"} noch{" "}
            {fehlend.map((feld, i) => (
              <Fragment key={feld}>
                {i > 0 && (i === fehlend.length - 1 ? " und " : ", ")}
                <button type="button" className="link-button" onClick={(event) => insFeld(event.currentTarget.form, feld)}>
                  {FIRMENFELD[feld]}
                </button>
              </Fragment>
            ))}
            .{" "}
          </>
        )}
        {steuernummerFehler && (
          <>
            <button type="button" className="link-button" onClick={(event) => insFeld(event.currentTarget.form, "steuernummer")}>
              Steuernummer
            </button>
            : {steuernummerFehler}
          </>
        )}
      </span>
    </div>
  );
}
