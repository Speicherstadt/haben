import { useRef, useState } from "react";
import { OBJEKT_SCHEMATA, REFERENZ_ARTEN, REFERENZ_MAX, type ReferenzFeld, type ReferenzWerte } from "../lib/referenzen.ts";
import { AddButton } from "./AddButton.tsx";
import { Field } from "./Field.tsx";
import { Icon } from "./Icon.tsx";
import { Select } from "./Select.tsx";

type ReferenzArt = (typeof REFERENZ_ARTEN)[number];

const artVon = (feld: ReferenzFeld): ReferenzArt => REFERENZ_ARTEN.find((art) => art.feld === feld)!;

/** Die Zeilen zum Stand: erst die schon gezeigten, dann, was inzwischen einen Wert hat, etwa vom Kunden; ohne beides die Bestellung */
export function referenzZeilen(gezeigt: readonly ReferenzFeld[], value: ReferenzWerte): ReferenzFeld[] {
  const zeilen = [...gezeigt, ...REFERENZ_ARTEN.map((art) => art.feld).filter((feld) => value[feld] !== "" && !gezeigt.includes(feld))];
  return zeilen.length > 0 ? zeilen : ["buyerOrderReference"];
}

/** Die Nummer wandert mit, wenn ihre Zeile eine andere Art bekommt; das Kennungsschema gehört nur zum Abrechnungsobjekt */
export function mitAndererArt(value: ReferenzWerte, von: ReferenzFeld, nach: ReferenzFeld): ReferenzWerte {
  return { ...ohneArt(value, von), [nach]: value[von] };
}

export function ohneArt(value: ReferenzWerte, feld: ReferenzFeld): ReferenzWerte {
  return { ...value, [feld]: "", ...(feld === "invoicedObjectIdentifier" ? { invoicedObjectScheme: "" } : {}) };
}

/**
 * Referenznummern nach EN 16931 (#389, #688) an Rechnung, Angebot und Vorlage: je Nummer eine Zeile aus Art und Eingabe, jede
 * Art höchstens einmal. So kostet ein Beleg ohne Referenzen eine Zeile statt neun Felder. Teil eines .form-grid
 */
export function OrderReferenceFields({
  value,
  onChange,
  disabled = false,
}: {
  value: ReferenzWerte;
  onChange: (value: ReferenzWerte) => void;
  disabled?: boolean;
}) {
  const [gezeigt, setGezeigt] = useState<ReferenzFeld[]>([]);
  const gruppe = useRef<HTMLFieldSetElement>(null);
  const zeilen = referenzZeilen(gezeigt, value);
  const frei = REFERENZ_ARTEN.find((art) => !zeilen.includes(art.feld));

  /** Jede Änderung hält die Zeilen fest, damit eine gerade geleerte stehen bleibt */
  function setzen(neu: ReferenzWerte, neueZeilen: ReferenzFeld[] = zeilen) {
    setGezeigt(neueZeilen);
    onChange(neu);
  }

  function entfernen(index: number) {
    setzen(
      ohneArt(value, zeilen[index]!),
      zeilen.filter((_, i) => i !== index),
    );
    // Wie in den Positionen: der nächste Mülleimer davor; an der einzigen Zeile fehlt er, dann der Knopf darunter
    requestAnimationFrame(() => {
      const eimer = gruppe.current?.querySelectorAll<HTMLElement>(".referenz-nummer > button");
      (eimer?.[Math.max(0, index - 1)] ?? gruppe.current?.querySelector<HTMLElement>(".line-add > button"))?.focus();
    });
  }

  return (
    <fieldset ref={gruppe} className="stack fieldset-plain referenzen">
      <legend>Referenznummern</legend>
      {zeilen.map((feld, index) => (
        <ReferenzZeile
          // Bewusst der Platz statt der Art: Nach dem Wechsel der Art behält die Auswahl den Fokus
          key={index}
          art={artVon(feld)}
          value={value}
          benutzt={zeilen}
          disabled={disabled}
          onArt={(neu) =>
            setzen(
              mitAndererArt(value, feld, neu),
              zeilen.map((zeile) => (zeile === feld ? neu : zeile)),
            )
          }
          onChange={(patch) => setzen({ ...value, ...patch })}
          onEntfernen={zeilen.length > 1 ? () => entfernen(index) : undefined}
        />
      ))}
      {!disabled && frei && (
        <AddButton
          flush
          onClick={() => setGezeigt([...zeilen, frei.feld])}
          fokus={() => gruppe.current?.querySelector<HTMLElement>(".referenz-zeile:last-of-type .select-button")}
        >
          Referenz hinzufügen
        </AddButton>
      )}
    </fieldset>
  );
}

function ReferenzZeile({
  art,
  value,
  benutzt,
  disabled,
  onArt,
  onChange,
  onEntfernen,
}: {
  art: ReferenzArt;
  value: ReferenzWerte;
  benutzt: readonly ReferenzFeld[];
  disabled: boolean;
  onArt: (feld: ReferenzFeld) => void;
  onChange: (patch: Partial<ReferenzWerte>) => void;
  /** Fehlt an der einzigen Zeile, sie lässt sich leeren */
  onEntfernen: (() => void) | undefined;
}) {
  return (
    <div className="referenz-zeile">
      <Field label="Art der Referenz" hint={art.bt}>
        {(control) => (
          <Select
            {...control}
            value={art.feld}
            options={REFERENZ_ARTEN.map(({ feld, titel, bt }) => ({
              value: feld,
              label: titel,
              description: bt,
              ...(feld !== art.feld && benutzt.includes(feld) ? { disabledReason: "Steht schon in einer anderen Zeile." } : {}),
            }))}
            disabled={disabled}
            onChange={(feld) => onArt(feld as ReferenzFeld)}
          />
        )}
      </Field>
      <div className="stack referenz-angaben">
        <Field
          label={
            <>
              Nummer<span className="visually-hidden"> zu {art.titel}</span>
            </>
          }
          hint={art.hinweis}
          announceHint
        >
          {(control) => (
            <div className="referenz-nummer">
              <input
                {...control}
                name={art.feld}
                value={value[art.feld]}
                onChange={(e) => onChange({ [art.feld]: e.target.value })}
                maxLength={REFERENZ_MAX}
                disabled={disabled}
                autoComplete="off"
                spellCheck={false}
              />
              {onEntfernen && !disabled && (
                <button type="button" className="btn btn-ghost btn-icon btn-danger" aria-label={`${art.titel} entfernen`} onClick={onEntfernen}>
                  <Icon name="trash" size={16} />
                </button>
              )}
            </div>
          )}
        </Field>
        {art.feld === "invoicedObjectIdentifier" && (
          <SchemaFeld value={value.invoicedObjectScheme} disabled={disabled} onChange={(invoicedObjectScheme) => onChange({ invoicedObjectScheme })} />
        )}
      </div>
    </div>
  );
}

/** Kennungsschema des Abrechnungsobjekts (BT-18-1): Ein anderer Code, etwa aus der REST-API, steht zusätzlich in der Liste */
function SchemaFeld({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (code: string) => void }) {
  const bekannt = value === "" || OBJEKT_SCHEMATA.some((schema) => schema.code === value);
  return (
    <Field label="Was die Nummer bezeichnet (optional)" hint="Kennungsschema in der E-Rechnung (BT-18-1).">
      {(control) => (
        <Select
          {...control}
          name="invoicedObjectScheme"
          value={value}
          options={[
            { value: "", label: "Ohne Angabe" },
            ...OBJEKT_SCHEMATA.map(({ code, titel }) => ({ value: code, label: titel, description: `Code ${code}` })),
            ...(bekannt ? [] : [{ value, label: `Code ${value}` }]),
          ]}
          disabled={disabled}
          onChange={onChange}
        />
      )}
    </Field>
  );
}
