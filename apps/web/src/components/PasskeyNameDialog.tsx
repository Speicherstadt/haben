import { type FormEvent, useState } from "react";
import { PASSKEY_NAME_MAX, passkeyNameError } from "../lib/passkey-name.ts";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { Field } from "./Field.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

/** Was der Dialog gerade tut: einen Passkey hinzufügen oder einen vorhandenen umbenennen (#2301) */
export type PasskeyNameTarget = { kind: "add"; name: string } | { kind: "rename"; id: string; name: string };

/**
 * Name eines Passkeys im Dialog, beim Hinzufügen vorbelegt mit dem Vorschlag aus dem Browser. `save` wirft bei einem Fehler;
 * der bleibt im Dialog, damit man es erneut versuchen kann (etwa nach abgebrochener Abfrage des Browsers). Nach Erfolg
 * schließt der Dialog, und die Karte meldet das Ergebnis.
 */
export function PasskeyNameDialog({
  target,
  save,
  onDone,
  onClose,
}: {
  target: PasskeyNameTarget;
  save: (name: string) => Promise<void>;
  onDone: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(target.name);
  const { busy, notice, run } = useAction();
  const { form, error, check } = useSubmitCheck({ name: passkeyNameError(name) });
  const adding = target.kind === "add";

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!check()) return;
    void run(() => save(name.trim())).then((ok) => ok && onDone());
  }

  return (
    <FormDialog open title={adding ? "Passkey hinzufügen" : "Passkey umbenennen"} onClose={onClose}>
      <form ref={form} onSubmit={onSubmit} noValidate>
        <Field label="Name" error={error("name")} hint={`Woran du ihn erkennst, etwa am Gerät. Höchstens ${PASSKEY_NAME_MAX} Zeichen.`}>
          {(control) => <input {...control} value={name} onChange={(e) => setName(e.target.value)} required maxLength={PASSKEY_NAME_MAX} autoComplete="off" />}
        </Field>
        <NoticeBanner notice={notice} />
        <div className="actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {adding ? "Hinzufügen" : "Umbenennen"}
          </button>
        </div>
      </form>
    </FormDialog>
  );
}
