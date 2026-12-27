import { MAX_ZAHLUNGSLINK, MAX_ZAHLUNGSLINK_TEXT, ZAHLUNGSLINK_PLATZHALTER, zahlungslinkProblem } from "@haben/core";
import { useState } from "react";
import { placeholderGroups } from "../../lib/placeholders.ts";
import { Field } from "../Field.tsx";
import { asCombobox, PlaceholderField } from "../PlaceholderField.tsx";

const PLATZHALTER = placeholderGroups(ZAHLUNGSLINK_PLATZHALTER);

/** Hier statt im Feld, weil die Prüfung beim Speichern den Wert braucht */
export function useZahlungslink(company: { zahlungslink: string }) {
  const [link, onLink] = useState(company.zahlungslink);
  return { link, onLink, fehler: { zahlungslink: zahlungslinkProblem(link.trim()) } };
}

/** Zahlungslink eines Zahlungsdienstes (#1912) und die Beschriftung seines QR-Codes; die Adresse prüft FirmaForm wie der Server */
export function ZahlungslinkFelder({
  link,
  onLink,
  text,
  error,
}: {
  link: string;
  onLink: (link: string) => void;
  text: string;
  error: (name: "zahlungslink") => string | undefined;
}) {
  return (
    <div className="form-row cols-2">
      <PlaceholderField
        label="Zahlungslink"
        placeholders={PLATZHALTER}
        value={link}
        warnUnknown={false}
        error={error("zahlungslink")}
        hint="Link zu PayPal.me oder einem anderen Zahlungsdienst. Steht als QR-Code auf Rechnung und Mahnung."
      >
        {(control) => (
          <input
            {...asCombobox(control)}
            name="zahlungslink"
            value={link}
            onChange={(event) => onLink(event.target.value)}
            maxLength={MAX_ZAHLUNGSLINK}
            inputMode="url"
            placeholder="https://paypal.me/name/{betrag}{waehrung}"
            spellCheck={false}
            autoCapitalize="off"
          />
        )}
      </PlaceholderField>
      <Field label="Beschriftung des Zahlungslinks" hint="Steht unter dem QR-Code. Ohne Eintrag „Online bezahlen“, auf englischen Belegen immer „Pay online“.">
        {(control) => <input {...control} name="zahlungslinkText" defaultValue={text} maxLength={MAX_ZAHLUNGSLINK_TEXT} placeholder="Bezahlen per PayPal" />}
      </Field>
    </div>
  );
}
