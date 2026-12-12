import { useState, type FormEvent } from "react";
import { authClient } from "../lib/auth-client.ts";
import { checkTwoFactorError } from "../lib/two-factor.ts";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";

export function TwoFactorChallenge({ onSuccess, onBack }: { onSuccess: () => Promise<void>; onBack: () => void }) {
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const { busy, notice, setNotice, run } = useAction();
  const { form, error, check } = useSubmitCheck({
    code: !code.trim()
      ? `${recovery ? "Wiederherstellungscode" : "Authenticator-Code"} fehlt.`
      : !recovery && !/^\d{6}$/.test(code.trim())
        ? "Authenticator-Code muss 6 Ziffern haben."
        : null,
  });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !check()) return;
    await run(async () => {
      const result = recovery
        ? await authClient.twoFactor.verifyBackupCode({ code: code.trim() })
        : await authClient.twoFactor.verifyTotp({ code: code.trim() });
      checkTwoFactorError(result.error);
      await onSuccess();
    });
  }
  return (
    <form ref={form} className="stack" onSubmit={submit} noValidate>
      <p className="muted">
        {recovery
          ? "Verwende einen deiner gespeicherten Wiederherstellungscodes. Jeder gilt nur einmal."
          : "Öffne deine Authenticator-App und gib den aktuellen Code für Haben ein."}
      </p>
      <Field label={recovery ? "Wiederherstellungscode" : "Authenticator-Code"} error={error("code")}>
        {(control) => (
          <input
            {...control}
            key={String(recovery)}
            name="code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoComplete="one-time-code"
            inputMode={recovery ? "text" : "numeric"}
            autoFocus
            required
          />
        )}
      </Field>
      <button className="btn btn-primary" type="submit" disabled={busy}>
        Anmeldung bestätigen
      </button>
      <button
        className="btn"
        type="button"
        disabled={busy}
        onClick={() => {
          setRecovery(!recovery);
          setCode("");
          setNotice(null);
        }}
      >
        {recovery ? "Authenticator-App verwenden" : "Wiederherstellungscode verwenden"}
      </button>
      <button className="btn btn-text" type="button" disabled={busy} onClick={onBack}>
        Zurück zur Anmeldung
      </button>
      <NoticeBanner notice={notice} />
    </form>
  );
}
