import { ASSET_METHODS, type AssetKind, type AssetMethod, usesUsefulLife } from "@haben/core";
import { AnlageDatumFeld } from "./AnlageDatumFeld.tsx";
import { AssetMethodOptions, hasMethodHint } from "./AssetMethodOptions.tsx";
import type { TeilProps } from "./AssetFormTeile.tsx";
import { Field } from "./Field.tsx";
import { Nutzungsdauer } from "./Nutzungsdauer.tsx";
import { Select } from "./Select.tsx";

/* Abschnitt „Abschreibung“ des Formulars für eine Anlage (AssetForm.tsx), mit dem Bestand bei Übernahme */

export function AssetOpening({ v, set, locked, error }: TeilProps & { locked: boolean }) {
  return (
    <>
      <div className="form-row cols-2">
        <Field label="Erster Tag in Haben" describedBy="opening-hint" error={error("openingDate")}>
          {(control) => <AnlageDatumFeld {...control} value={v.openingDate} onChange={(wert) => set({ openingDate: wert })} disabled={locked} required />}
        </Field>
        <Field label="Restbuchwert zum Vortag (€)" describedBy="opening-hint" error={error("opening")}>
          {(control) => (
            <input {...control} inputMode="decimal" value={v.openingBookValue} onChange={(e) => set({ openingBookValue: e.target.value })} disabled={locked} />
          )}
        </Field>
      </div>
      <p id="opening-hint" className="field-hint">
        Aus dem Anlagenverzeichnis der bisherigen Buchhaltung: der erste Tag, an dem Haben die Anlage führt (ein Monatserster oder der Anschaffungstag), und der
        Buchwert am Tag davor, etwa 01.01. und der Buchwert zum 31.12. des Vorjahres. Haben schreibt ab diesem Monat über die restliche Nutzungsdauer ab.
      </p>
    </>
  );
}

/**
 * Wählbare Methoden: Elektro nur bei Fahrzeugen im Einzelunternehmen; bei einer Beleg-Anlage (`fromDocument`) nur
 * Methoden auf dem Anlagekonto der Art, GWG und Sammelposten legt die Belegbuchung mit eigenem Konto fest.
 */
export function methodChoices(kind: AssetKind, fromDocument: boolean, elektroOffered: boolean): AssetMethod[] {
  const all = Object.keys(ASSET_METHODS) as AssetMethod[];
  return all.filter((m) => (m !== "elektro" || (kind === "kfz" && elektroOffered)) && (!fromDocument || (m !== "gwg" && m !== "sammelposten")));
}

export function AssetDepreciation({
  v,
  set,
  error,
  locked,
  lifeEditable,
  switchEditable,
  elektroOffered,
  showOpening,
  lifeMonths,
}: TeilProps & { locked: boolean; lifeEditable: boolean; switchEditable: boolean; elektroOffered: boolean; showOpening: boolean; lifeMonths: number | null }) {
  // Bei einer Beleg-Anlage vor der ersten AfA bleibt das Anlagekonto: nur Methoden ohne eigenes Konto
  const methodLocked = locked && !lifeEditable;
  return (
    <section className="form-section" aria-labelledby="asset-depreciation">
      <h3 id="asset-depreciation">Abschreibung</h3>
      <p id="asset-depreciation-hint" className="field-hint">
        Die Kosten einer Anlage verteilst du auf mehrere Jahre; nur bei GWG und bei Computern und Software setzt du sie im Jahr des Kaufs ganz ab (Fachwort:
        AfA, Absetzung für Abnutzung).
      </p>
      <div className="form-row cols-2">
        <Field
          label="Abschreibung"
          className="asset-wahl"
          describedBy={hasMethodHint(v.method) ? "asset-depreciation-hint method-hint" : "asset-depreciation-hint"}
        >
          {(control) => (
            <Select
              {...control}
              value={v.method}
              options={Object.entries(ASSET_METHODS)
                .filter(([value]) => value === v.method || methodChoices(v.kind, locked, elektroOffered).includes(value as AssetMethod))
                .map(([value, label]) => ({ value, label }))}
              onChange={(method) => set({ method: method as AssetMethod })}
              disabled={methodLocked}
            />
          )}
        </Field>
        {usesUsefulLife(v.method) && (
          <Nutzungsdauer kind={v.kind} years={v.years} onYears={(years) => set({ years })} error={error("years")} disabled={locked && !lifeEditable} />
        )}
      </div>
      <AssetMethodOptions
        method={v.method}
        acquisitionDate={v.acquisitionDate}
        lifeMonths={lifeMonths}
        rate={v.rateText}
        onRate={(rateText) => set({ rateText })}
        linearFrom={v.linearFrom}
        onLinearFrom={(linearFrom) => set({ linearFrom })}
        memo={v.memoValue}
        onMemo={(memoValue) => set({ memoValue })}
        locked={methodLocked}
        switchEditable={switchEditable}
        rateError={error("rate")}
        linearFromError={error("linearFrom")}
      />
      {showOpening && <AssetOpening v={v} set={set} locked={locked} error={error} />}
    </section>
  );
}
