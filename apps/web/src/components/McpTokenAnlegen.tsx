import { useState, type FormEvent } from "react";
import type { getMcpSettings } from "../server/functions/mcp.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { Field } from "./Field.tsx";
import { nachPruefung } from "../lib/felder-pruefen.ts";

type Data = Awaited<ReturnType<typeof getMcpSettings>>;

/**
 * Neues Token: Name, Gültigkeit und Rechte. Die Rechte zum Festschreiben (#1918) und zum Aktivieren von Vorlagen gelten
 * nur für eine Quelle, aus der schon Rechnungen oder Vorlagen kommen; ohne sie lassen sie sich nicht wählen. Die eine
 * gewählte Quelle gilt für beide.
 */
export function TokenAnlegen({
  scopes,
  quellen,
  busy,
  onCreate,
}: {
  scopes: Data["scopes"];
  quellen: string[];
  busy: boolean;
  onCreate: (event: FormEvent<HTMLFormElement>) => Promise<boolean>;
}) {
  const [mitQuelle, setMitQuelle] = useState<string[]>([]);
  useFokusNachSperre(busy);
  return (
    <form
      noValidate
      onSubmit={nachPruefung(async (event) => {
        if (await onCreate(event)) setMitQuelle([]);
      })}
      aria-label="Neues Token"
    >
      <fieldset className="form-grid fieldset-plain" disabled={busy}>
        <Field label="Name">{(control) => <input {...control} name="name" required maxLength={80} placeholder="Claude Code am Laptop" />}</Field>
        <Field label="Gültig">
          {(control) => (
            <select {...control} name="days" defaultValue="90">
              <option value="30">30 Tage</option>
              <option value="90">90 Tage</option>
              <option value="365">1 Jahr</option>
            </select>
          )}
        </Field>
        <fieldset style={{ border: 0, padding: 0, margin: 0, gridColumn: "1 / -1" }}>
          <legend className="small" style={{ fontWeight: 500, marginBottom: 4 }}>
            Rechte
          </legend>
          {scopes.map((scope) => (
            <label key={scope.id} className="checkbox">
              <input
                type="checkbox"
                name="scopes"
                value={scope.id}
                defaultChecked={scope.id === "haben:lesen"}
                disabled={scope.mitQuelle && quellen.length === 0}
                onChange={
                  scope.mitQuelle
                    ? (e) => {
                        const checked = e.currentTarget.checked;
                        setMitQuelle((ids) => (checked ? [...ids, scope.id] : ids.filter((id) => id !== scope.id)));
                      }
                    : undefined
                }
              />
              <span>
                {scope.label} <span className="mono small muted">{scope.id}</span>
                {scope.mitQuelle && quellen.length === 0 && (
                  <span className="small muted"> · erst wählbar, wenn ein Dienst Entwürfe oder Vorlagen mit externalSource angelegt hat</span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
        {mitQuelle.length > 0 && (
          <Field
            label="Quelle des Dienstes"
            hint="Das Token schreibt nur Entwürfe dieser Quelle (externalSource) fest und schaltet nur Vorlagen dieser Quelle ein und aus, keine anderen."
          >
            {(control) => (
              <select {...control} name="finalizeSource" required defaultValue="">
                <option value="" disabled>
                  Quelle wählen
                </option>
                {quellen.map((quelle) => (
                  <option key={quelle} value={quelle}>
                    {quelle}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <div className="actions" style={{ gridColumn: "1 / -1" }}>
          <button type="submit" className="btn" disabled={busy}>
            Token anlegen
          </button>
        </div>
      </fieldset>
    </form>
  );
}
