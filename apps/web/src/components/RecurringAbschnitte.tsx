import { TAX_TREATMENTS } from "@haben/core";
import type { ReactNode } from "react";
import { Accordion, useAbschnitteHalten } from "./Accordion.tsx";
import { ArbeitskostenField } from "./ArbeitskostenField.tsx";
import { Field } from "./Field.tsx";
import { type Aufklappen, EinklappAbschnitt } from "./firma/EinklappAbschnitt.tsx";
import { FORMAT_KURZ, steuerKurz, zahlungKurz } from "./invoice-editor-abschnitte.ts";
import { InvoiceFormatField } from "./InvoiceFormatField.tsx";
import { OutgoingTaxFields } from "./OutgoingTaxFields.tsx";
import { PaymentMethodField, PaymentTermField } from "./PaymentMethodFields.tsx";
import { PropertyRetentionField } from "./PropertyRetentionField.tsx";
import type { FormState, TeilProps } from "./RecurringFormParts.tsx";
import { Select } from "./Select.tsx";

// Karte unter den Positionen der Serie (DESIGN.md, Beleg-Editoren): was eine Vorgabe hat, eingeklappt, das Gesetzte hinter dem
// Titel, in der Folge des Blatts wie im Rechnungseditor. Zuletzt, was am Termin geschieht. Offen oder zu hält RecurringForm
// (useAbschnitte), damit ein Fehler an einem Feld darin den Abschnitt aufklappt.

export type SerieAbschnitt = "zahlung" | "steuer" | "format" | "termin";

/** Anker-IDs der Überschriften; über sie findet der Fokus den Abschnitt eines Felds mit Fehler */
export const SERIE_ABSCHNITT_ID: Record<SerieAbschnitt, string> = {
  zahlung: "serie-zahlung",
  steuer: "serie-steuer",
  format: "serie-format",
  termin: "serie-termin",
};

/** Die Felder je Abschnitt: Schlüssel der Prüfung im Browser (RecurringForm) und Namen am Fehler des Servers */
export const SERIE_FELDER: Record<SerieAbschnitt, RegExp> = {
  zahlung: /^(term|paymentTermDays|paymentMethod)$/,
  steuer: /^(tax|taxTreatment|taxDetails|exemption\w*|propertyRetention|arbeitskosten\w*)$/,
  format: /^format$/,
  termin: /^(mode|sendByMail|active)$/,
};

/** Die Vorlage kennt keine Zahlung vorab; das Mandat wählt jeder Lauf selbst */
const ZAHLUNGSARTEN = ["ueberweisung", "lastschrift"] as const;

/** Was am Termin entsteht: `mode` und `sendByMail` der Vorlage in einer Auswahl */
const AM_TERMIN = [
  { value: "entwurf", label: "Als Entwurf anlegen", description: "Du prüfst die Rechnung und schreibst sie selbst fest." },
  { value: "festschreiben", label: "Sofort festschreiben", description: "Haben vergibt die Nummer, erzeugt PDF und E-Rechnung und bucht sie." },
  {
    value: "mail",
    label: "Festschreiben und per E-Mail senden",
    description: "Wie „Sofort festschreiben“, dazu die E-Mail an den Kunden mit der Vorlage aus Einstellungen › E-Mail-Versand.",
  },
] as const;
type AmTermin = (typeof AM_TERMIN)[number]["value"];

const amTermin = (v: Pick<FormState, "mode" | "sendByMail">): AmTermin => (v.mode === "entwurf" ? "entwurf" : v.sendByMail ? "mail" : "festschreiben");

export function RecurringAbschnitte(
  props: TeilProps & {
    kleinunternehmer: boolean;
    abschnitt: (id: SerieAbschnitt) => Aufklappen;
    arbeitskosten: boolean;
    setArbeitskosten: (an: boolean) => void;
  },
) {
  const { v, set, error } = props;
  const { abschnitt, nachlauf } = useAbschnitteHalten(props.abschnitt, SERIE_ABSCHNITT_ID);
  return (
    <Accordion style={nachlauf ? { marginBottom: nachlauf } : undefined}>
      <EinklappAbschnitt
        titel="Zahlung"
        kurz={zahlungKurz({ rechnung: true, zahlungsart: v.paymentMethod, tage: v.paymentTermDays, faellig: null, skonto: false })}
        ebene={2}
        {...abschnitt("zahlung")}
      >
        <Raster>
          <PaymentTermField
            name="paymentTermDays"
            value={v.paymentTermDays}
            dueDate=""
            valid={!error("term")}
            error={error("term")}
            onChange={(paymentTermDays) => set({ paymentTermDays })}
          />
          <PaymentMethodField
            value={v.paymentMethod}
            methods={ZAHLUNGSARTEN}
            style={{ gridColumn: "1 / -1" }}
            hint={
              v.paymentMethod === "lastschrift"
                ? "Jede Rechnung nimmt das jüngste Mandat des Kunden, das am Fälligkeitstag gilt, und kündigt den Einzug an diesem Tag an. Ohne gültiges Mandat entsteht keine Rechnung, der Hinweis steht dann an der Vorlage."
                : undefined
            }
            onChange={(paymentMethod) => set({ paymentMethod: paymentMethod === "lastschrift" ? "lastschrift" : "ueberweisung" })}
          />
        </Raster>
      </EinklappAbschnitt>
      <EinklappAbschnitt
        titel="Steuer"
        kurz={steuerKurz({
          behandlung: TAX_TREATMENTS[v.taxTreatment].kurz,
          waehrung: null,
          kurs: "",
          grundstueck: v.propertyRetention,
          arbeitskosten: props.arbeitskosten,
        })}
        ebene={2}
        {...abschnitt("steuer")}
      >
        <Raster>
          <OutgoingTaxFields
            treatment={v.taxTreatment}
            details={v.taxDetails}
            exemptionReason={v.exemptionReason}
            kleinunternehmer={props.kleinunternehmer}
            error={error("tax")}
            reasonError={error("exemption")}
            onTreatmentChange={(taxTreatment) => set({ taxTreatment })}
            onDetailsChange={(taxDetails) => set({ taxDetails })}
            onReasonChange={(exemptionReason) => set({ exemptionReason })}
          />
        </Raster>
        <PropertyRetentionField checked={v.propertyRetention} onChange={(propertyRetention) => set({ propertyRetention })} />
        <ArbeitskostenField checked={props.arbeitskosten} onChange={props.setArbeitskosten} />
      </EinklappAbschnitt>
      <EinklappAbschnitt titel="E-Rechnung" kurz={FORMAT_KURZ[v.format]} ebene={2} {...abschnitt("format")}>
        <InvoiceFormatField value={v.format} onChange={(format) => set({ format })} />
      </EinklappAbschnitt>
      <EinklappAbschnitt titel="Am Termin" kurz={terminKurz(v)} ebene={2} {...abschnitt("termin")}>
        <Raster>
          <Field label="Neue Rechnung" style={{ gridColumn: "1 / -1" }}>
            {(control) => (
              <Select
                {...control}
                name="mode"
                value={amTermin(v)}
                options={[...AM_TERMIN]}
                onChange={(wahl) => set({ mode: wahl === "entwurf" ? "entwurf" : "festschreiben", sendByMail: wahl === "mail" })}
              />
            )}
          </Field>
        </Raster>
        <VorlageAktiv checked={v.active} onChange={(active) => set({ active })} />
      </EinklappAbschnitt>
    </Accordion>
  );
}

const Raster = ({ children }: { children: ReactNode }) => <div className="form-grid">{children}</div>;

/** „Als Entwurf anlegen“, „Festschreiben und per E-Mail senden, inaktiv“; „inaktiv“ wie das Merkmal in der Liste */
export function terminKurz(v: Pick<FormState, "mode" | "sendByMail" | "active">): string {
  const was = AM_TERMIN.find((wahl) => wahl.value === amTermin(v))!.label;
  return v.active ? was : `${was}, inaktiv`;
}

function VorlageAktiv({ checked, onChange }: { checked: boolean; onChange: (active: boolean) => void }) {
  return (
    <div className="checkbox-hinted">
      <label className="checkbox">
        <input type="checkbox" name="active" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby="serie-aktiv-hinweis" />
        Vorlage aktiv
      </label>
      <span id="serie-aktiv-hinweis" className="field-hint">
        Ausgeschaltet entstehen keine neuen Rechnungen.
      </span>
    </div>
  );
}
