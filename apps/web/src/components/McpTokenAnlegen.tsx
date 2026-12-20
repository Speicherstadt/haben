import { useState, type FormEvent } from "react";
import type { getMcpSettings } from "../server/functions/mcp.ts";
import { useFokusNachSperre } from "../lib/use-fokus-nach-sperre.ts";
import { Field } from "./Field.tsx";
import { nachPruefung } from "../lib/felder-pruefen.ts";

type Data = Awaited<ReturnType<typeof getMcpSettings>>;

/**
 * Neues Token: Name, Gültigkeit und Rechte. Die Rechte der Quelle (festschreiben, stornieren, korrigieren, mahnen) gelten
 * nur für eine Quelle, aus der schon Rechnungen kommen (#1918, #3562); ohne solche Rechnungen lassen sie sich nicht wählen.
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
  // Gewählte Rechte der Quelle; mit dem ersten erscheint die Wahl der Quelle
  const [mitQuelle, setMitQuelle] = useState<ReadonlySet<string>>(new Set());
  const waehlen = (id: string, checked: boolean) =>
    setMitQuelle((vorher) => {
      const naechste = new Set(vorher);
      if (checked) naechste.add(id);
      else naechste.delete(id);
      return naechste;
    });
  useFokusNachSperre(busy);
  return (
    <form
      noValidate
      onSubmit={nachPruefung(async (event) => {
        if (await onCreate(event)) setMitQuelle(new Set());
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
                disabled={scope.quelle && quellen.length === 0}
                onChange={scope.quelle ? (e) => waehlen(scope.id, e.currentTarget.checked) : undefined}
              />
              <span>
                {scope.label} <span className="mono small muted">{scope.id}</span>
                {scope.quelle && quellen.length === 0 && (
                  <span className="small muted"> · erst wählbar, wenn ein Dienst Entwürfe mit externer Referenz angelegt hat</span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
        {mitQuelle.size > 0 && (
          <Field label="Quelle der Rechnungen" hint="Die gewählten Rechte gelten nur für Rechnungen dieser Quelle (externalSource), für keine anderen.">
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
