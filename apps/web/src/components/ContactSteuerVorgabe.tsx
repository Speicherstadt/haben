import { type Section4Provision, TAX_TREATMENTS, type TaxTreatment } from "@haben/core";
import { befreiungsOptionen } from "./BefreiungFelder.tsx";
import { Field } from "./Field.tsx";
import { treatmentGroups } from "./OutgoingTaxFields.tsx";
import { Select, type SelectGroup } from "./Select.tsx";

/** Die Vorgabe am Kontakt (#2512): Behandlung, leer = wie in den Firmendaten, und die Vorschrift bei „steuerfrei“ */
export interface SteuerVorgabe {
  taxTreatment: TaxTreatment | "";
  taxExemption: Section4Provision | null;
}

/** Für die Überschrift von „Weitere Angaben“: „Umsatzsteuer Bauleistung (§ 13b)“; leer ohne Vorgabe */
export const steuerVorgabeKurz = (taxTreatment: TaxTreatment | "") => (taxTreatment ? `Umsatzsteuer ${TAX_TREATMENTS[taxTreatment].kurz}` : "");

/** „wie in den Einstellungen“ vorn, darunter die Gruppen des Editors mit denselben Sperren für Kleinunternehmer */
export function steuerVorgabeGruppen(kleinunternehmer: boolean): SelectGroup[] {
  const firma = kleinunternehmer ? TAX_TREATMENTS.kleinunternehmer.kurz : TAX_TREATMENTS.regulaer.kurz;
  return [
    { title: "Vorgabe", options: [{ value: "", label: "wie in den Einstellungen", description: `Neue Belege beginnen mit „${firma}“.` }] },
    ...treatmentGroups(kleinunternehmer),
  ];
}

const VORSCHRIFTEN: Record<string, Section4Provision> = { "14a": { number: "14", letter: "a" }, "21": { number: "21" } };

/**
 * Umsatzsteuer für neue Rechnungen, Angebote und Vorlagen an diesen Kunden (#2512). Nur eine Vorgabe: Im Beleg lässt sie sich
 * ändern, und ob die Voraussetzungen beim Kunden noch gelten, prüft man dort. Der Knopf der Auswahl schickt nichts ab; die
 * Werte gehen über die versteckten Felder mit dem Formular (kontaktEingaben in ContactForm.tsx).
 */
export function ContactSteuerVorgabe({
  value,
  onChange,
  kleinunternehmer,
}: {
  value: SteuerVorgabe;
  onChange: (value: SteuerVorgabe) => void;
  kleinunternehmer: boolean;
}) {
  const { taxTreatment, taxExemption } = value;
  const vorschrift = taxExemption ? `${taxExemption.number}${taxExemption.letter ?? ""}` : "";
  return (
    <>
      <Field
        label="Umsatzsteuer"
        hint="Vorgabe für neue Rechnungen, Angebote und Vorlagen an diesen Kunden, etwa Bauleistung nach § 13b; im Beleg lässt sie sich ändern. Passt sie nicht zur Kleinunternehmerregelung, gilt die aus den Einstellungen."
      >
        {(control) => (
          <Select
            {...control}
            name="taxTreatment"
            value={taxTreatment}
            groups={steuerVorgabeGruppen(kleinunternehmer)}
            onChange={(treatment) => onChange({ taxTreatment: treatment as TaxTreatment | "", taxExemption: treatment === "steuerfrei" ? taxExemption : null })}
          />
        )}
      </Field>
      {taxTreatment === "steuerfrei" && (
        <Field label="Befreiungsvorschrift" hint="Die Vorschrift für die Leistungen an diesen Kunden; neue Belege übernehmen sie samt Hinweis.">
          {(control) => (
            <Select
              {...control}
              name="taxExemption"
              value={vorschrift}
              options={befreiungsOptionen(taxExemption)}
              onChange={(key) => onChange({ taxTreatment, taxExemption: VORSCHRIFTEN[key] ?? (key === vorschrift ? taxExemption : null) })}
            />
          )}
        </Field>
      )}
      {/* Nach den Auswahlen: Ein Fehler vom Server sucht das erste Feld mit seinem Namen und soll den Knopf finden */}
      <input type="hidden" name="taxTreatment" value={taxTreatment} />
      <input type="hidden" name="taxExemption" value={taxTreatment === "steuerfrei" && taxExemption ? JSON.stringify(taxExemption) : ""} />
    </>
  );
}
