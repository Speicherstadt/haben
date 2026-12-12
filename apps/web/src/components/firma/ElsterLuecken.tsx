import { Fragment } from "react";
import { COMPANY_FIELD_LABEL, type CompanyField } from "../../lib/company-fields.ts";

/** Formularfelder je Angabe; bei der Anschrift das erste leere */
const FELDNAMEN: Record<CompanyField, string[]> = {
  name: ["name"],
  anschrift: ["strasse", "plz", "ort"],
  bundesland: ["bundesland"],
  steuernummer: ["steuernummer"],
  einkunftsart: ["einkunftsart"],
  taetigkeit: ["taetigkeit"],
};

/** Setzt den Fokus ins erste leere Feld der Angabe; das Formular scrollt es dabei ins Bild */
function insFeld(form: HTMLFormElement | null, feld: CompanyField) {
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
export function ElsterLuecken({ missingFields, taxNumberIssue }: { missingFields: CompanyField[]; taxNumberIssue: string | null }) {
  if (missingFields.length === 0 && !taxNumberIssue) return null;
  return (
    <div className="banner" role="status">
      <span>
        {missingFields.length > 0 && (
          <>
            Für ELSTER {missingFields.length === 1 ? "fehlt" : "fehlen"} noch{" "}
            {missingFields.map((feld, i) => (
              <Fragment key={feld}>
                {i > 0 && (i === missingFields.length - 1 ? " und " : ", ")}
                <button type="button" className="link-button" onClick={(event) => insFeld(event.currentTarget.form, feld)}>
                  {COMPANY_FIELD_LABEL[feld]}
                </button>
              </Fragment>
            ))}
            .{" "}
          </>
        )}
        {taxNumberIssue && (
          <>
            <button type="button" className="link-button" onClick={(event) => insFeld(event.currentTarget.form, "steuernummer")}>
              Steuernummer
            </button>
            : {taxNumberIssue}
          </>
        )}
      </span>
    </div>
  );
}
