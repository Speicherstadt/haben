import type { RefObject } from "react";
import { AddButton } from "./AddButton.tsx";
import { ButtonTip } from "./ButtonTip.tsx";
import { Field } from "./Field.tsx";
import { FieldGroup } from "./FieldGroup.tsx";
import { Icon } from "./Icon.tsx";

type Konto = { id: string; name: string };

export function KontenAuswahl({
  konten,
  kontoIds,
  alleKonten,
  busy,
  verfuegbar,
  fehler,
  refs,
  onHinzufuegen,
  onSetzen,
  onEntfernen,
}: {
  konten: Konto[];
  kontoIds: string[];
  alleKonten: boolean;
  busy: boolean;
  verfuegbar: boolean;
  fehler: Record<string, string>;
  refs: RefObject<Record<string, HTMLInputElement | HTMLSelectElement | null>>;
  onHinzufuegen: () => void;
  onSetzen: (index: number, id: string) => void;
  onEntfernen: (index: number) => void;
}) {
  if (alleKonten) return null;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {kontoIds.map((kontoId, index) => (
        <div key={index} className="form-row buchungsregel-konto">
          <button
            type="button"
            className="btn btn-icon btn-sm btn-ghost"
            disabled={busy}
            onClick={() => onEntfernen(index)}
            aria-label={`Konto ${index + 1} entfernen`}
          >
            <Icon name="close" size={16} />
            <ButtonTip>Konto entfernen</ButtonTip>
          </button>
          <Field label="Konto" error={fehler[`konto-${index}`]}>
            {(control) => (
              <select
                {...control}
                ref={(el) => {
                  refs.current[`konto-${index}`] = el;
                }}
                value={kontoId}
                onChange={(event) => onSetzen(index, event.target.value)}
                required
              >
                <option value="">Konto</option>
                {kontoId && !konten.some((konto) => konto.id === kontoId) && <option value={kontoId}>Konto nicht mehr verfügbar</option>}
                {konten.map((konto) => (
                  <option key={konto.id} value={konto.id} disabled={kontoIds.includes(konto.id) && konto.id !== kontoId}>
                    {konto.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      ))}
      {konten.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          Es gibt kein Konto, für das eine Buchungsregel möglich ist.
        </p>
      ) : (
        <div style={{ paddingLeft: 52 }}>
          <AddButton onClick={onHinzufuegen} disabled={busy || !verfuegbar}>
            Konto hinzufügen
          </AddButton>
        </div>
      )}
    </div>
  );
}

export function GeltungWahl({
  alleKonten,
  error,
  geltungRef,
  onChange,
}: {
  alleKonten: boolean;
  error?: string;
  geltungRef?: (el: HTMLInputElement | null) => void;
  onChange: (alleKonten: boolean) => void;
}) {
  return (
    <FieldGroup label={<span className="buchungsregel-abschnitt">Regel gilt für</span>} error={error}>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", paddingLeft: 52 }}>
        <label className="checkbox">
          <input ref={geltungRef} type="radio" name="buchungsregel-geltung" checked={alleKonten} onChange={() => onChange(true)} /> Alle Konten
        </label>
        <label className="checkbox">
          <input type="radio" name="buchungsregel-geltung" checked={!alleKonten} onChange={() => onChange(false)} /> Ausgewählte Konten
        </label>
      </div>
    </FieldGroup>
  );
}
