import {
  formatTaxRate,
  istOss,
  landName,
  OSS_SAETZE,
  ossIssues,
  ossSaetze,
  vatTerritoriesFor,
  vatTerritory,
  type OutgoingTaxDetails,
  type TaxTreatment,
} from "@haben/core";
import { useId } from "react";
import { Field } from "./Field.tsx";
import { Select } from "./Select.tsx";
import { VatTerritoryField } from "./VatTerritoryField.tsx";
import { VatTerritoryHint } from "./VatTerritoryHint.tsx";

/** Tatsächlicher Leistungsort einer Auslandsleistung; auch die Übernahme einer Fremdrechnung fragt ihn so ab (#1392) */
export function ForeignTaxFields({
  values,
  disabled,
  update,
  treatment,
  kleinunternehmer,
  leistungstag,
}: {
  values: OutgoingTaxDetails;
  disabled: boolean;
  update: (patch: Partial<OutgoingTaxDetails>) => void;
  treatment: TaxTreatment;
  /** Gelten für die Leistung die Regeln des Kleinunternehmers (kleinunternehmerRegelnGelten)? Dann ist der Ort Pflicht */
  kleinunternehmer: boolean;
  /** Tag der Leistung einer Rechnung; nach ihm richten sich die Sätze im One-Stop-Shop */
  leistungstag?: string | undefined;
}) {
  const oss = istOss(treatment);
  const required = kleinunternehmer || treatment === "eu_sonstige" || oss;
  const hintId = useId();
  const place = values.foreignPlace;
  const country = place?.country ?? "";
  const hasPostalCode = vatTerritoriesFor(country).length > 0;
  const confirmed = place?.noForeignVat ? place.vatTerritory : undefined;
  const territory = vatTerritory(country, place?.postalCode, confirmed);
  const describedBy = territory ? hintId : undefined;
  return (
    <>
      {oss ? (
        <Verbrauchsland place={place} leistungstag={leistungstag} describedBy={describedBy} disabled={disabled} update={update} />
      ) : (
        <Field
          label="Land des tatsächlichen Leistungsorts"
          describedBy={describedBy}
          hint="Ländercode, z. B. AT oder CH. Der Leistungsort folgt der Leistung; die Kundenanschrift allein genügt nicht (§ 3a UStG)."
        >
          {(control) => (
            <input
              {...control}
              value={country}
              onChange={(event) => update({ foreignPlace: { country: event.target.value.toUpperCase(), noForeignVat: false } })}
              maxLength={2}
              pattern="[A-Z]{2}"
              placeholder={treatment === "drittland" ? "CH" : "AT"}
              disabled={disabled}
              required={required}
            />
          )}
        </Field>
      )}
      {hasPostalCode && (
        <Field
          label={oss ? "PLZ am Ort des Verbrauchs (optional)" : "PLZ des tatsächlichen Leistungsorts (optional)"}
          describedBy={describedBy}
          hint={
            oss
              ? "Bei einem umsatzsteuerlichen Sondergebiet selbst eintragen; dort gilt der One-Stop-Shop nicht. Die Kundenanschrift wird nicht übernommen."
              : "Bei einem umsatzsteuerlichen Sondergebiet selbst eintragen. Die Kundenanschrift wird nicht übernommen; danach die ausländische Behandlung erneut bestätigen."
          }
        >
          {(control) => (
            <input
              {...control}
              value={place?.postalCode ?? ""}
              onChange={(event) => update({ foreignPlace: { ...place, country, postalCode: event.target.value, noForeignVat: false } })}
              maxLength={20}
              disabled={disabled}
            />
          )}
        </Field>
      )}
      <VatTerritoryField
        country={country}
        value={place?.vatTerritory}
        label={oss ? "Umsatzsteuerliches Sondergebiet am Ort des Verbrauchs" : "Umsatzsteuerliches Sondergebiet des Leistungsorts"}
        disabled={disabled}
        onChange={(value) => update({ foreignPlace: { ...place, country, vatTerritory: value ?? undefined, noForeignVat: false } })}
      />
      <VatTerritoryHint id={hintId} country={country} postalCode={place?.postalCode} confirmed={confirmed} />
      {!oss && (
        <ForeignVatConfirmation
          checked={place?.noForeignVat ?? false}
          disabled={disabled}
          required={required || Boolean(place?.vatTerritory) || (treatment === "drittland" && Boolean(territory))}
          onChange={(noForeignVat) => update({ foreignPlace: { ...place, country, noForeignVat } })}
        />
      )}
      {!place && !oss && (
        <p className="field-hint" style={{ margin: 0 }}>
          Gesamtumsatz: Leistungsort ungeklärt.
        </p>
      )}
    </>
  );
}

const VERBRAUCHSLAENDER = Object.keys(OSS_SAETZE)
  .map((code) => ({ value: code, label: landName(code) }))
  .toSorted((a, b) => a.label.localeCompare(b.label, "de"));

/**
 * Verbrauchsland im One-Stop-Shop (#3657). Zur Wahl stehen nur Länder mit hinterlegten Sätzen; ein anderes kommt mit einem
 * Kunden im Inland oder außerhalb der EU und steht mit seinem Fehler da. Der Hinweis sagt den Normalsatz an, auf den ein Wechsel
 * die Positionen setzt (mitErlaubtemSatz).
 */
function Verbrauchsland({
  place,
  leistungstag,
  describedBy,
  disabled,
  update,
}: {
  place: OutgoingTaxDetails["foreignPlace"];
  leistungstag: string | undefined;
  describedBy: string | undefined;
  disabled: boolean;
  update: (patch: Partial<OutgoingTaxDetails>) => void;
}) {
  const country = place?.country ?? "";
  const fehler = disabled || !leistungstag ? undefined : ossIssues(place, leistungstag, [])[0];
  const [normalsatz] = leistungstag ? ossSaetze(country, leistungstag) : [];
  const fremd = country !== "" && !OSS_SAETZE[country] ? [{ value: country, label: landName(country) }] : [];
  return (
    <Field
      label="Land des Verbrauchs"
      describedBy={describedBy}
      error={fehler}
      announceError="polite"
      announceHint
      hint={`${normalsatz === undefined ? "" : `Normalsatz ${formatTaxRate(normalsatz)}, einen ermäßigten wählst du je Position. `}Ware: wohin sie geliefert wird; digitale Leistung: wo der Kunde wohnt (§ 3c Abs. 1, § 3a Abs. 5 UStG).`}
    >
      {(control) => (
        <Select
          {...control}
          name="verbrauchsland"
          value={country}
          options={[...(country === "" ? [{ value: "", label: "Bitte wählen" }] : []), ...fremd, ...VERBRAUCHSLAENDER]}
          disabled={disabled}
          required
          onChange={(value) => update({ foreignPlace: { country: value, noForeignVat: false } })}
        />
      )}
    </Field>
  );
}

function ForeignVatConfirmation({
  checked,
  disabled,
  required,
  onChange,
}: {
  checked: boolean;
  disabled: boolean;
  required: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Field
      label="Ausländische Umsatzsteuer"
      hint="Leistungsort und ausländische Behandlung sind geprüft. Ausländische Steuersätze, One-Stop-Shop und das besondere EU-Kleinunternehmerverfahren sind nicht enthalten."
    >
      {(control) => (
        <Select
          {...control}
          value={checked ? "bestaetigt" : ""}
          options={[
            { value: "", label: "Noch nicht bestätigt" },
            {
              value: "bestaetigt",
              label: "Geprüft",
              closedLabel: "Geprüft: keine ausländische Umsatzsteuer",
              description: "Keine ausländische Umsatzsteuer auszuweisen.",
            },
          ]}
          disabled={disabled}
          required={required}
          onChange={(value) => onChange(value === "bestaetigt")}
        />
      )}
    </Field>
  );
}
