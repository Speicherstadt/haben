import { useState } from "react";
import type { loadCompany } from "../../server/modules/stammdaten/index.ts";
import { Field } from "../Field.tsx";
import { EinklappAbschnitt } from "./EinklappAbschnitt.tsx";
import { handelsregisterKurz } from "./kurzwerte.ts";

type Firma = Awaited<ReturnType<typeof loadCompany>>;

/** Nur in einer GmbH oder UG; ohne diese Felder bleiben die gespeicherten Angaben, siehe onSubmit in FirmaForm */
export function Handelsregister({
  company,
  einzelkaufmann = false,
  letterIssues,
  offen,
  onOffen,
}: {
  company: Firma;
  einzelkaufmann?: boolean;
  letterIssues: string[];
  offen: boolean;
  onOffen: (offen: boolean) => void;
}) {
  const [registernummer, setRegisternummer] = useState(company.registernummer);
  return (
    <EinklappAbschnitt
      id="company-register"
      titel={einzelkaufmann ? "Handelsregister" : "Handelsregister und Geschäftsführung"}
      kurz={handelsregisterKurz(registernummer, letterIssues.length > 0)}
      offen={offen}
      onOffen={onOffen}
    >
      <p className="field-hint" style={{ marginTop: 0 }}>
        {einzelkaufmann
          ? "Pflichtangaben nach § 37a HGB: Haben übernimmt Ort der Handelsniederlassung, Registergericht und HRA-Nummer auf Geschäftsbriefe und in E-Mails. Die vollständige Firma mit Rechtsformzusatz steht im Abschnitt Unternehmen."
          : "Gehören in den Jahresabschluss (§ 264 Abs. 1a HGB) und auf jeden Geschäftsbrief (§ 35a GmbHG): Haben druckt sie in den Fuß der Belege und hängt sie an E-Mails an. Sie stehen im Registerauszug."}
      </p>
      {letterIssues.length > 0 && (
        <div className="banner" id="letter-issues">
          Für Rechnungen und Geschäftsbriefe fehlt noch ({einzelkaufmann ? "§ 37a HGB" : "§ 35a GmbHG"}): {letterIssues.join(", ")}.
        </div>
      )}
      <div className="form-row cols-2">
        <Field
          label={einzelkaufmann ? "Ort der Handelsniederlassung" : "Sitz"}
          hint={einzelkaufmann ? "Wie im Register; leer = Ort der Anschrift." : "Laut Gesellschaftsvertrag; leer = Ort der Anschrift."}
        >
          {(control) => <input {...control} name="sitz" defaultValue={company.sitz} maxLength={100} placeholder={company.ort} />}
        </Field>
        <Field label="Registergericht">
          {(control) => (
            <input {...control} name="registergericht" defaultValue={company.registergericht} maxLength={100} placeholder="z. B. Amtsgericht Bremen" />
          )}
        </Field>
        <Field label="Registernummer">
          {(control) => (
            <input
              {...control}
              name="registernummer"
              value={registernummer}
              onChange={(event) => setRegisternummer(event.target.value)}
              maxLength={40}
              placeholder={einzelkaufmann ? "z. B. HRA 12345" : "z. B. HRB 12345 HB"}
              className="mono"
            />
          )}
        </Field>
      </div>
      {!einzelkaufmann && (
        <div className="form-row cols-2">
          <Field label="Geschäftsführer" hint="Alle, einer je Zeile, mit ausgeschriebenem Vornamen.">
            {(control) => (
              <textarea
                {...control}
                name="geschaeftsfuehrer"
                defaultValue={company.geschaeftsfuehrer}
                maxLength={1000}
                rows={2}
                placeholder="z. B. Erika Mustermann"
              />
            )}
          </Field>
          <Field label="Vorsitz des Aufsichtsrats" hint="Nur, wenn die Gesellschaft einen Aufsichtsrat mit Vorsitz hat.">
            {(control) => <input {...control} name="aufsichtsratVorsitz" defaultValue={company.aufsichtsratVorsitz} maxLength={200} />}
          </Field>
        </div>
      )}
    </EinklappAbschnitt>
  );
}
