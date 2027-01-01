import {
  type BuchungsregelBedingung,
  type BuchungsregelFeld,
  type BuchungsregelOperator,
  BUCHUNGSREGEL_BETRAG_OPERATOREN,
  BUCHUNGSREGEL_TEXT_OPERATOREN,
  formatDecimal,
} from "@haben/core";
import { Fragment, type RefObject } from "react";
import { AddButton } from "./AddButton.tsx";
import { ButtonTip } from "./ButtonTip.tsx";
import { Field } from "./Field.tsx";
import { Icon } from "./Icon.tsx";

export type BedingungForm = { feld: BuchungsregelFeld | ""; operator: BuchungsregelOperator | ""; text: string; betrag: string };

export const neueBedingung = (): BedingungForm => ({ feld: "", operator: "", text: "", betrag: "" });

export const alsForm = (bedingung: BuchungsregelBedingung): BedingungForm => ({
  feld: bedingung.feld,
  operator: bedingung.operator,
  text: bedingung.text ?? "",
  betrag: bedingung.betrag !== undefined ? formatDecimal(bedingung.betrag) : "",
});

const FELDER: { value: BuchungsregelFeld; label: string }[] = [
  { value: "gegenpartei", label: "Gegenpartei" },
  { value: "betrag", label: "Betrag" },
  { value: "verwendungszweck", label: "Verwendungszweck" },
];

const OPERATOREN: Record<BuchungsregelOperator, string> = {
  ist: "ist",
  istNicht: "ist nicht",
  enthaelt: "enthält",
  enthaeltNicht: "enthält nicht",
  groesser: "größer als",
  kleiner: "kleiner als",
};

export function BedingungenFelder({
  bedingungen,
  alleBedingungen,
  busy,
  fehler,
  refs,
  onAendern,
  onFeld,
  onEntfernen,
  onHinzufuegen,
  onVerknuepfung,
}: {
  bedingungen: BedingungForm[];
  alleBedingungen: boolean;
  busy: boolean;
  fehler: Record<string, string>;
  refs: RefObject<Record<string, HTMLInputElement | HTMLSelectElement | null>>;
  onAendern: (index: number, aenderung: Partial<BedingungForm>) => void;
  onFeld: (index: number, feld: BuchungsregelFeld | "") => void;
  onEntfernen: (index: number) => void;
  onHinzufuegen: () => void;
  onVerknuepfung: (alleBedingungen: boolean) => void;
}) {
  return (
    <fieldset className="fieldset-plain" disabled={busy}>
      <legend>
        <span className="buchungsregel-abschnitt">Bedingungen</span>
      </legend>
      <div className="stack" style={{ gap: 12 }}>
        {bedingungen.map((bedingung, index) => {
          const operatoren = bedingung.feld === "betrag" ? BUCHUNGSREGEL_BETRAG_OPERATOREN : BUCHUNGSREGEL_TEXT_OPERATOREN;
          return (
            <Fragment key={index}>
              {index > 0 && (
                <div style={{ marginLeft: 52 }}>
                  {index === 1 ? (
                    <Field label="Bedingungen verknüpfen" hideLabel style={{ gap: 0, width: "fit-content" }}>
                      {(control) => (
                        <select
                          {...control}
                          value={alleBedingungen ? "und" : "oder"}
                          disabled={busy}
                          onChange={(event) => onVerknuepfung(event.target.value === "und")}
                        >
                          <option value="und">UND</option>
                          <option value="oder">ODER</option>
                        </select>
                      )}
                    </Field>
                  ) : (
                    <span className="small muted">{alleBedingungen ? "UND" : "ODER"}</span>
                  )}
                </div>
              )}
              <div className="form-row buchungsregel-bedingung">
                <button
                  type="button"
                  className="btn btn-icon btn-sm btn-ghost"
                  disabled={busy || bedingungen.length === 1}
                  onClick={() => onEntfernen(index)}
                  aria-label={`Bedingung ${index + 1} entfernen`}
                >
                  <Icon name="close" size={16} />
                  <ButtonTip>Bedingung entfernen</ButtonTip>
                </button>
                <Field label="Feld" error={fehler[`feld-${index}`]}>
                  {(control) => (
                    <select
                      {...control}
                      ref={(el) => {
                        refs.current[`feld-${index}`] = el;
                      }}
                      value={bedingung.feld}
                      onChange={(event) => onFeld(index, event.target.value as BuchungsregelFeld | "")}
                      required
                    >
                      <option value="">Feld</option>
                      {FELDER.map((feld) => (
                        <option key={feld.value} value={feld.value}>
                          {feld.label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Bedingung" error={fehler[`bedingung-${index}`]}>
                  {(control) => (
                    <select
                      {...control}
                      ref={(el) => {
                        refs.current[`bedingung-${index}`] = el;
                      }}
                      value={bedingung.operator}
                      disabled={!bedingung.feld}
                      onChange={(event) => onAendern(index, { operator: event.target.value as BuchungsregelOperator })}
                      required
                    >
                      <option value="">Bedingung</option>
                      {operatoren.map((operator) => (
                        <option key={operator} value={operator}>
                          {OPERATOREN[operator]}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Wert" error={fehler[`wert-${index}`]}>
                  {(control) =>
                    bedingung.feld === "betrag" ? (
                      <input
                        {...control}
                        ref={(el) => {
                          refs.current[`wert-${index}`] = el;
                        }}
                        inputMode="decimal"
                        value={bedingung.betrag}
                        onChange={(event) => onAendern(index, { betrag: event.target.value })}
                        placeholder="Wert"
                        required
                      />
                    ) : (
                      <input
                        {...control}
                        ref={(el) => {
                          refs.current[`wert-${index}`] = el;
                        }}
                        value={bedingung.text}
                        onChange={(event) => onAendern(index, { text: event.target.value })}
                        maxLength={200}
                        placeholder="Wert"
                        required
                      />
                    )
                  }
                </Field>
              </div>
            </Fragment>
          );
        })}
      </div>
      <div style={{ marginTop: 16, paddingLeft: 52 }}>
        <AddButton onClick={onHinzufuegen} disabled={busy}>
          Bedingung hinzufügen
        </AddButton>
      </div>
    </fieldset>
  );
}
