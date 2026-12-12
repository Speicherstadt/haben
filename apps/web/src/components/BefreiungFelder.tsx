import { section4Note, VORSTEUER_BEFREIUNGEN } from "@haben/core";
import { Field } from "./Field.tsx";
import type { DetailsProps, TaxFieldsProps } from "./OutgoingTaxFields.tsx";

/** Auswahl der Befreiungsvorschrift für „Steuerfreie Leistung“ (§ 4 Nr. 8 ff.) und „Steuerfrei mit Vorsteuerabzug“ */
export function ExemptionFields({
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

/**
 * Vorschrift einer Befreiung mit Vorsteuerabzug (#2883): Die Auswahl setzt den Hinweis auf der Rechnung und ordnet § 4 Nr. 2
 * dem Gesamtumsatz zu. Ein anderer Hinweis (etwa § 4 Nr. 3 bis 7) bleibt als eigener Text darunter möglich.
 */
export function VorsteuerBefreiungField({
  disabled,
  update,
  exemptionReason,
  onReasonChange,
}: DetailsProps & Pick<TaxFieldsProps, "exemptionReason" | "onReasonChange">) {
  const gewaehlt = VORSTEUER_BEFREIUNGEN.find((b) => b.note === exemptionReason)?.key ?? "";
  return (
    <Field label="Befreiungsvorschrift" hint="Wähle die für diese Leistung geprüfte Vorschrift. Die Auswahl gilt für den ganzen Beleg.">
      {(control) => (
        <select
          {...control}
          value={gewaehlt}
          disabled={disabled}
          onChange={(event) => {
            const befreiung = VORSTEUER_BEFREIUNGEN.find((b) => b.key === event.target.value);
            update({ exemption: befreiung ? { ...befreiung.exemption } : null });
            onReasonChange(befreiung?.note ?? "");
          }}
        >
          <option value="">Andere Vorschrift (Hinweis selbst eintragen)</option>
          {VORSTEUER_BEFREIUNGEN.map((b) => (
            <option key={b.key} value={b.key}>
              {b.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
