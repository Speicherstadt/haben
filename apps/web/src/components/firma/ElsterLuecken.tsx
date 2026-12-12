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

/** Bedienbare Felder einer Angabe; ein verstecktes oder gesperrtes zählt nicht (Bundesland aus der Steuernummer) */
function felderVon(form: HTMLFormElement | null, feld: CompanyField): (HTMLInputElement | HTMLSelectElement)[] {
  return FELDNAMEN[feld].flatMap((name) => {
    const element = form?.elements.namedItem(name);
    const bedienbar = (element instanceof HTMLInputElement && element.type !== "hidden") || element instanceof HTMLSelectElement;
    return bedienbar && !element.disabled ? [element] : [];
  });
}

/**
 * Setzt den Fokus ins erste leere Feld der Angabe; das Formular scrollt es dabei ins Bild. Geht das Feld nicht, etwa das
 * Bundesland, das die Steuernummer festlegt, geht der Fokus in die Steuernummer.
 */
function insFeld(form: HTMLFormElement | null, feld: CompanyField) {
  const felder = felderVon(form, feld);
  const ziel = felder.find((element) => element.value.trim() === "") ?? felder[0] ?? felderVon(form, "steuernummer")[0];
  ziel?.focus();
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
