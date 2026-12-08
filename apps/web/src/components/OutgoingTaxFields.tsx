import { outgoingTaxIssues, section4Note, TAX_TREATMENTS, vatTerritory, type OutgoingTaxDetails, type TaxTreatment } from "@haben/core";
import { useId } from "react";
import { Select, type SelectGroup } from "./Select.tsx";
import { Field } from "./Field.tsx";
import { VatTerritoryHint } from "./VatTerritoryHint.tsx";

export const EMPTY_DETAILS: OutgoingTaxDetails = { exemption: null, ancillary: null, foreignPlace: null, assetDisposal: false };
const KU_TREATMENTS: TaxTreatment[] = ["kleinunternehmer", "steuerfrei", "reverse_charge", "drittland", "eu_sonstige", "nicht_steuerbar"];

/** Die Behandlungen nach Ort des Kunden, je mit einem Satz; Paragrafen stehen im Hinweis unter der Auswahl (treatmentHint) */
const TREATMENT_GROUPS: { title: string; treatments: [TaxTreatment, string][] }[] = [
  {
    title: "Inland",
    treatments: [
      ["regulaer", "Mit Umsatzsteuer, den Satz wählst du je Position."],
      ["nicht_steuerbar", "Schadensersatz oder nachgewiesene Mahnkosten ohne Leistungsaustausch."],
      ["bauleistung_13b", "Bauleistung an ein Bauunternehmen, das die Steuer selbst abführt."],
      ["steuerfrei", "Ohne Umsatzsteuer, etwa für Heilbehandlung oder Unterricht; den Grund wählst du darunter."],
      ["kleinunternehmer", "Die Rechnung weist keine Umsatzsteuer aus, weil du die Kleinunternehmerregelung nutzt."],
    ],
  },
  {
    title: "EU",
    treatments: [
      [
        "reverse_charge",
        "Dienstleistung oder Nutzungsrecht an ein Unternehmen mit USt\u2011IdNr. in einem anderen EU-Land; das Unternehmen führt die Steuer selbst ab.",
      ],
      [
        "eu_sonstige",
        "Nur wenn kein Reverse Charge gilt: Dienstleistung oder Nutzungsrecht mit Leistungsort in einem anderen EU-Land, etwa an Privatkunden; ohne ausländische Umsatzsteuer auf der Rechnung.",
      ],
      ["ig_lieferung", "Ware an ein Unternehmen mit USt\u2011IdNr. in einem anderen EU-Land, steuerfrei mit Nachweis der Lieferung."],
    ],
  },
  {
    title: "Außerhalb der EU",
    treatments: [
      [
        "drittland",
        "Dienstleistung oder Nutzungsrecht mit Leistungsort außerhalb der EU, etwa an ein Unternehmen in der Schweiz; in Deutschland ohne Umsatzsteuer.",
      ],
      ["ausfuhr", "Ware, die die EU verlässt, steuerfrei mit Ausfuhrnachweis."],
    ],
  },
];

/** Passt die Behandlung zur Kleinunternehmerregelung aus den Firmeneinstellungen? */
const allowed = (value: TaxTreatment, kleinunternehmer: boolean) => (kleinunternehmer ? KU_TREATMENTS.includes(value) : value !== "kleinunternehmer");

/**
 * Warum die Behandlung nicht zur Kleinunternehmerregelung der Firma passt: derselbe Satz wie der Fehler beim Speichern
 * (outgoingTaxIssues), damit Grund in der Liste und Fehler unter dem Feld nicht auseinanderlaufen; passt sie, undefined
 */
export function exclusionReason(value: TaxTreatment, kleinunternehmer: boolean): string | undefined {
  return allowed(value, kleinunternehmer) ? undefined : outgoingTaxIssues(value, null, kleinunternehmer)[0];
}

/**
 * Die Auswahl „Umsatzsteuer“ in ihren Gruppen. Was die Kleinunternehmerregelung der Firma ausschließt, steht gesperrt
 * mit Grund am Ende seiner Gruppe, damit man es findet und weiß, warum (DESIGN.md, Auswahllisten). Bei Kleinunternehmern
 * steht § 19 als Normalfall vorn.
 */
export function treatmentGroups(kleinunternehmer: boolean): SelectGroup[] {
  return TREATMENT_GROUPS.map(({ title, treatments }) => {
    const options = treatments.map(([value, description]) => {
      const reason = exclusionReason(value, kleinunternehmer);
      return { value, label: TAX_TREATMENTS[value].label, closedLabel: TAX_TREATMENTS[value].kurz, description, ...(reason ? { disabledReason: reason } : {}) };
    });
    const rank = (value: string) => (kleinunternehmer && value === "kleinunternehmer" ? 0 : 1);
    return { title, options: options.sort((a, b) => Number(Boolean(a.disabledReason)) - Number(Boolean(b.disabledReason)) || rank(a.value) - rank(b.value)) };
  });
}

interface TaxFieldsProps {
  treatment: TaxTreatment;
  details: OutgoingTaxDetails | null;
  exemptionReason: string;
  kleinunternehmer: boolean;
  disabled?: boolean;
  error?: string;
  reasonError?: string;
  describedBy?: string | undefined;
  onTreatmentChange: (value: TaxTreatment) => void;
  onDetailsChange: (value: OutgoingTaxDetails) => void;
  onReasonChange: (value: string) => void;
}

interface DetailsProps {
  values: OutgoingTaxDetails;
  disabled: boolean;
  update: (patch: Partial<OutgoingTaxDetails>) => void;
}

/** Dieselbe ausdrückliche Zuordnung für Rechnung, Angebot und Serienvorlage; kein Lesen der Vorschrift aus freiem Text. */
export function OutgoingTaxFields(props: TaxFieldsProps) {
  const {
    treatment,
    details,
    exemptionReason,
    kleinunternehmer,
    disabled = false,
    error,
    reasonError,
    describedBy,
    onTreatmentChange,
    onDetailsChange,
    onReasonChange,
  } = props;
  const values = details ?? EMPTY_DETAILS;
  const canonicalNote = treatment === "steuerfrei" ? section4Note(values.exemption) : null;
  const foreign = treatment === "reverse_charge" || treatment === "drittland" || treatment === "eu_sonstige";
  const problems = disabled ? [] : outgoingTaxIssues(treatment, details, kleinunternehmer);
  // Passt die Behandlung nicht zur Firma (alter Entwurf), zeigt das schon das geschlossene Feld: als Fehler direkt darunter
  const fieldError = error ?? (disabled ? undefined : exclusionReason(treatment, kleinunternehmer));
  const update = (patch: Partial<OutgoingTaxDetails>) => onDetailsChange({ ...values, ...patch });
  const detailsProps = { values, disabled, update };

  function chooseTreatment(value: TaxTreatment) {
    onTreatmentChange(value);
    onReasonChange("");
    // Eine neue Behandlung braucht eine eigene Zuordnung und bei Auslandsleistungen eine erneute Bestätigung.
    update({ exemption: null, ancillary: null, foreignPlace: null, ...(value === "nicht_steuerbar" ? { assetDisposal: false } : {}) });
  }

  return (
    <div className="stack" style={{ gridColumn: "1 / -1" }}>
      <Field label="Umsatzsteuer" hint={treatmentHint(treatment, kleinunternehmer)} error={fieldError} describedBy={describedBy}>
        {(control) => (
          <Select
            {...control}
            value={treatment}
            groups={treatmentGroups(kleinunternehmer)}
            disabled={disabled}
            onChange={(value) => chooseTreatment(value as TaxTreatment)}
          />
        )}
      </Field>
      {treatment === "steuerfrei" && <ExemptionFields {...detailsProps} kleinunternehmer={kleinunternehmer} onReasonChange={onReasonChange} />}
      {foreign && <ForeignTaxFields {...detailsProps} treatment={treatment} kleinunternehmer={kleinunternehmer} />}
      {TAX_TREATMENTS[treatment].note !== null && (
        <Field
          label={treatment === "steuerfrei" ? "Hinweis zur Steuerbefreiung" : "Hinweis zur Umsatzsteuer (optional)"}
          hint={canonicalNote ? "Aus der zugeordneten Vorschrift; steht auf dem Beleg." : undefined}
          error={reasonError}
        >
          {(control) => (
            <input
              {...control}
              value={canonicalNote ?? exemptionReason}
              onChange={(event) => onReasonChange(event.target.value)}
              maxLength={300}
              placeholder={TAX_TREATMENTS[treatment].note ?? ""}
              readOnly={disabled || Boolean(canonicalNote)}
              required={treatment === "steuerfrei"}
            />
          )}
        </Field>
      )}
      <AssetDisposalField {...detailsProps} />
      {treatment === "steuerfrei" && <TurnoverFields {...detailsProps} />}
      {problems
        .filter((problem) => problem !== fieldError)
        .map((problem) => (
          <p key={problem} className="field-error" style={{ margin: 0 }}>
            {problem}
          </p>
        ))}
    </div>
  );
}

function ExemptionFields({
  values,
  disabled,
  update,
  kleinunternehmer,
  onReasonChange,
}: DetailsProps & Pick<TaxFieldsProps, "kleinunternehmer" | "onReasonChange">) {
  const provision = values.exemption;
  const provisionKey = provision ? `${provision.number}${provision.letter ?? ""}` : "";
  return (
    <>
      <Field
        label="Befreiungsvorschrift"
        hint="Wähle die für diese Leistung geprüfte Vorschrift. Die Auswahl gilt für den ganzen Beleg und setzt die gesetzlichen Voraussetzungen voraus."
      >
        {(control) => (
          <select
            {...control}
            value={provisionKey}
            disabled={disabled}
            required={kleinunternehmer}
            onChange={(event) => {
              const exemption = event.target.value === "14a" ? { number: "14", letter: "a" } : event.target.value === "21" ? { number: "21" } : null;
              update({ exemption });
              if (exemption) onReasonChange(section4Note(exemption)!);
            }}
          >
            <option value="">Nicht zugeordnet (ungeklärt)</option>
            <option value="14a">Heilbehandlung (§ 4 Nr. 14 Buchst. a UStG)</option>
            <option value="21">Unterricht und Bildung (§ 4 Nr. 21 UStG)</option>
            {provision && provisionKey !== "14a" && provisionKey !== "21" && (
              <option value={provisionKey} disabled>
                Bisherige Vorschrift: § 4 Nr. {provision.number}
                {provision.letter ? ` Buchst. ${provision.letter}` : ""} UStG
              </option>
            )}
          </select>
        )}
      </Field>
      {!provision && (
        <p className="field-hint" style={{ margin: 0 }}>
          Gesamtumsatz: Vorschrift ungeklärt. Ein bisheriger Befreiungstext wird nicht automatisch zugeordnet.
        </p>
      )}
    </>
  );
}

/** Tatsächlicher Leistungsort einer Auslandsleistung; auch die Übernahme einer Fremdrechnung fragt ihn so ab (#1392) */
export function ForeignTaxFields({
  values,
  disabled,
  update,
  treatment,
  kleinunternehmer,
}: DetailsProps & Pick<TaxFieldsProps, "treatment" | "kleinunternehmer">) {
  const required = kleinunternehmer || treatment === "eu_sonstige";
  const hintId = useId();
  const hasPostalCode = ["DE", "ES", "IT", "GR"].includes(values.foreignPlace?.country ?? "");
  const territory = vatTerritory(values.foreignPlace?.country, values.foreignPlace?.postalCode);
  const describedBy = hasPostalCode && territory ? hintId : undefined;
  return (
    <>
      <Field
        label="Land des tatsächlichen Leistungsorts"
        describedBy={describedBy}
        hint="Ländercode, z. B. AT oder CH. Der Leistungsort folgt der Leistung; die Kundenanschrift allein genügt nicht (§ 3a UStG)."
      >
        {(control) => (
          <input
            {...control}
            value={values.foreignPlace?.country ?? ""}
            onChange={(event) => update({ foreignPlace: { country: event.target.value.toUpperCase(), noForeignVat: false } })}
            maxLength={2}
            pattern="[A-Z]{2}"
            placeholder={treatment === "drittland" ? "CH" : "AT"}
            disabled={disabled}
            required={required}
          />
        )}
      </Field>
      {hasPostalCode && (
        <>
          <Field
            label="PLZ des tatsächlichen Leistungsorts (optional)"
            describedBy={describedBy}
            hint="Bei einem umsatzsteuerlichen Sondergebiet selbst eintragen. Die Kundenanschrift wird nicht übernommen; danach die ausländische Behandlung erneut bestätigen."
          >
            {(control) => (
              <input
                {...control}
                value={values.foreignPlace?.postalCode ?? ""}
                onChange={(event) => update({ foreignPlace: { country: values.foreignPlace!.country, postalCode: event.target.value, noForeignVat: false } })}
                maxLength={20}
                disabled={disabled}
              />
            )}
          </Field>
          <VatTerritoryHint id={hintId} country={values.foreignPlace?.country} postalCode={values.foreignPlace?.postalCode} />
        </>
      )}
      <Field
        label="Ausländische Umsatzsteuer"
        hint="Leistungsort und ausländische Behandlung sind geprüft. Ausländische Steuersätze, OSS und das besondere EU-Kleinunternehmerverfahren sind nicht enthalten."
      >
        {(control) => (
          <select
            {...control}
            value={values.foreignPlace?.noForeignVat ? "bestaetigt" : ""}
            disabled={disabled}
            required={required || (treatment === "drittland" && Boolean(territory))}
            onChange={(event) =>
              update({
                foreignPlace: { ...values.foreignPlace, country: values.foreignPlace?.country ?? "", noForeignVat: event.target.value === "bestaetigt" },
              })
            }
          >
            <option value="">Behandlung noch nicht bestätigt</option>
            <option value="bestaetigt">Geprüft: keine ausländische Umsatzsteuer auszuweisen</option>
          </select>
        )}
      </Field>
      {!values.foreignPlace && (
        <p className="field-hint" style={{ margin: 0 }}>
          Gesamtumsatz: Leistungsort ungeklärt.
        </p>
      )}
    </>
  );
}

/**
 * Verkauf einer Anlage (#2022): bucht auf die Verkaufskonten, zählt in der EÜR in Zeile 19 und im Gesamtumsatz nicht
 * (§ 19 Abs. 2 Satz 2 UStG). Sichtbar bei den Steuerangaben, weil es Buchung und EÜR jeder Rechnung betrifft.
 */
function AssetDisposalField({ values, disabled, update }: DetailsProps) {
  return (
    <Field
      label="Verkauf aus dem Anlagevermögen"
      hint="Etwa ein gebrauchtes betriebliches Gerät. Der Erlös zählt in der EÜR in Zeile 19 und nicht im Gesamtumsatz. Den Abgang trägst du zusätzlich an der Anlage ein."
    >
      {(control) => (
        <select
          {...control}
          value={values.assetDisposal ? "ja" : "nein"}
          disabled={disabled}
          onChange={(event) => update({ assetDisposal: event.target.value === "ja" })}
        >
          <option value="nein">Nein</option>
          <option value="ja">Ja, Verkauf eines Wirtschaftsguts des Anlagevermögens</option>
        </select>
      )}
    </Field>
  );
}

/** Seltene Angaben zur Zählung des Gesamtumsatzes bei Befreiungen nach § 4 UStG, eingeklappt */
function TurnoverFields({ values, disabled, update }: DetailsProps) {
  return (
    <details>
      <summary className="small">Angaben zum Gesamtumsatz (§ 19 Abs. 2 UStG)</summary>
      <div className="stack" style={{ marginTop: 8 }}>
        <Field
          label="Hilfsumsatz"
          hint="Für die Zählung bei § 4 Nr. 8 Buchst. a–h, Nr. 9 Buchst. a und Nr. 10 UStG; bei Heilbehandlung und Unterricht ohne Auswirkung."
        >
          {(control) => (
            <select
              {...control}
              value={values.ancillary === null ? "" : values.ancillary ? "ja" : "nein"}
              disabled={disabled}
              onChange={(event) => update({ ancillary: event.target.value === "" ? null : event.target.value === "ja" })}
            >
              <option value="">Nicht geklärt</option>
              <option value="nein">Nein</option>
              <option value="ja">Ja</option>
            </select>
          )}
        </Field>
      </div>
    </details>
  );
}

const KU_HINT = "Die Kleinunternehmerregelung lässt eine eigene Befreiung oder einen geklärten ausländischen Leistungsort zu.";

/** Hinweis mit Vorschrift und Kennzahl unter der Auswahl der Behandlung; auch die Übernahme einer Fremdrechnung zeigt ihn */
export function treatmentHint(treatment: TaxTreatment, kleinunternehmer: boolean): string | undefined {
  switch (treatment) {
    case "kleinunternehmer":
      return kleinunternehmer
        ? "Kleinunternehmerregelung nach § 19 UStG, in den Einstellungen eingetragen. Eigene Befreiungen und geklärte Auslandsleistungen wählst du je Beleg."
        : "Kleinunternehmerregelung nach § 19 UStG; gilt nur, wenn sie in den Einstellungen eingeschaltet ist.";
    case "reverse_charge":
      return "Nur für Dienstleistungen und Nutzungsrechte (sonstige Leistungen, § 3 Abs. 9 UStG) an Unternehmen im EU-Ausland mit USt\u2011IdNr.; der Leistungsort liegt beim Kunden (§ 3a Abs. 2 UStG). Zusätzlich in der Zusammenfassenden Meldung angeben. Nicht für Privatkunden.";
    case "bauleistung_13b":
      return "Bauleistung (§ 13b Abs. 2 Nr. 4 UStG) an einen Unternehmer, der selbst nachhaltig Bauleistungen erbringt; Nachweis ist die Bescheinigung USt 1 TG seines Finanzamts (§ 13b Abs. 5 Satz 2 UStG). Der Kunde schuldet die Steuer, die Rechnung zeigt keine Umsatzsteuer und den Hinweis „Steuerschuldnerschaft des Leistungsempfängers“ (§ 14a Abs. 5 UStG). Haben meldet Kz 60. Nicht als Kleinunternehmer.";
    case "drittland":
      return "Dienstleistung oder Nutzungsrecht (sonstige Leistung, § 3 Abs. 9 UStG) mit Leistungsort im Nicht-EU-Ausland (§ 3a UStG): in Deutschland nicht steuerbar, Kz 45.";
    case "nicht_steuerbar":
      return "Kein Leistungsaustausch, etwa echter Schadensersatz oder nachgewiesene Mahnkosten. Belege nach Abschn. 1.3 Abs. 1 und 6 UStAE.";
    case "eu_sonstige":
      return "Ohne Reverse Charge: für geklärte Dienstleistungen und Nutzungsrechte mit Leistungsort im EU-Ausland (§ 3a UStG), auch an Privatkunden, ohne auszuweisende ausländische Umsatzsteuer. In Deutschland nicht steuerbar. Kein B2B-Reverse-Charge.";
    case "ig_lieferung":
      return "Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b, § 6a UStG): nur für Ware an einen Kunden mit USt\u2011IdNr. in einem anderen EU-Land. Den Gelangensnachweis (§ 17a UStDV) zur Rechnung aufbewahren; Haben meldet Kz 41 und die Zusammenfassende Meldung.";
    case "ausfuhr":
      return "Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a, § 6 UStG): nur für Ware, die ins Drittland gelangt, mit Ausfuhrnachweis (§§ 8–11 UStDV). Dienstleistungen ins Drittland sind „Nicht-EU-Ausland: Dienstleistung, ohne deutsche Umsatzsteuer“.";
    case "steuerfrei":
      return `Steuerbefreiung nach § 4 UStG; die Vorschrift gibst du darunter an.${kleinunternehmer ? ` ${KU_HINT}` : ""}`;
    default:
      return kleinunternehmer ? KU_HINT : undefined;
  }
}
