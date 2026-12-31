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
  onHinzufuegen,
  onSetzen,
  onEntfernen,
}: {
  konten: Konto[];
  kontoIds: string[];
  alleKonten: boolean;
  busy: boolean;
  verfuegbar: boolean;
  onHinzufuegen: () => void;
  onSetzen: (index: number, id: string) => void;
  onEntfernen: (index: number) => void;
}) {
  if (alleKonten) return null;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {kontoIds.map((kontoId, index) => (
        <div key={index} className="form-row" style={{ gridTemplateColumns: "auto minmax(0, 1fr)", alignItems: "end" }}>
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
          <Field label="Konto">
            {(control) => (
              <select {...control} value={kontoId} onChange={(event) => onSetzen(index, event.target.value)} required>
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
        <div className="actions" style={{ marginLeft: 52 }}>
          <button type="button" className="btn btn-dashed" disabled={busy || !verfuegbar} onClick={onHinzufuegen}>
            <Icon name="plus" size={16} />
            Konto hinzufügen
          </button>
        </div>
      )}
    </div>
  );
}

export function GeltungWahl({ alleKonten, onChange }: { alleKonten: boolean; onChange: (alleKonten: boolean) => void }) {
  return (
    <FieldGroup label={<span className="buchungsregel-abschnitt">Regel gilt für</span>}>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", paddingLeft: 52 }}>
        <label className="checkbox">
          <input type="radio" name="buchungsregel-geltung" checked={alleKonten} onChange={() => onChange(true)} /> Alle Konten
        </label>
        <label className="checkbox">
          <input type="radio" name="buchungsregel-geltung" checked={!alleKonten} onChange={() => onChange(false)} /> Ausgewählte Konten
        </label>
      </div>
    </FieldGroup>
  );
}
