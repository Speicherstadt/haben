import { qrSvg } from "@haben/dokumente/qr";
import { useId, useState, type FormEvent } from "react";
import { authClient } from "../lib/auth-client.ts";
import { checkTwoFactorError } from "../lib/two-factor.ts";
import { useAction } from "../lib/use-action.ts";
import { useSubmitCheck } from "../lib/use-submit-check.ts";
import { Field } from "./Field.tsx";
import { NoticeBanner } from "./NoticeBanner.tsx";
import { RecoveryCodes } from "./RecoveryCodes.tsx";

export function TwoFactorSetup({ uri, codes, onCancel }: { uri: string; codes: string[]; onCancel: () => void }) {
  const savedError = useId();
  const [code, setCode] = useState("");
  const [saved, setSaved] = useState(false);
  const { busy, notice, run } = useAction();
  const { form, error, check } = useSubmitCheck({
    code: !code.trim() ? "Authenticator-Code fehlt." : /^\d{6}$/.test(code.trim()) ? null : "Authenticator-Code muss 6 Ziffern haben.",
    saved: saved ? null : "Bestätigung fehlt.",
  });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !check()) return;
    await run(async () => {
      checkTwoFactorError((await authClient.twoFactor.verifyTotp({ code: code.trim() })).error);
      window.location.assign("/login");
    });
  }
  return (
    <form ref={form} className="stack" onSubmit={submit} noValidate>
      <p>Scanne den QR-Code mit deiner Authenticator-App. Alternativ kannst du den Einrichtungsschlüssel von Hand eingeben.</p>
      <img
        className="two-factor-qr"
        src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(uri, 4))}`}
        alt="QR-Code für die Einrichtung der Authenticator-App"
        width={240}
        height={240}
      />
      <p className="two-factor-secret">
        Einrichtungsschlüssel: <code>{new URL(uri).searchParams.get("secret")}</code>
      </p>
      <RecoveryCodes codes={codes} />
      <div className="checkbox-hinted">
        <label className="checkbox">
          <input
            name="saved"
            type="checkbox"
            checked={saved}
            onChange={(e) => setSaved(e.target.checked)}
            aria-invalid={Boolean(error("saved")) || undefined}
            aria-describedby={error("saved") ? savedError : undefined}
          />
          Ich habe die Wiederherstellungscodes sicher aufbewahrt.
        </label>
        {error("saved") && (
          <span id={savedError} className="field-error">
            {error("saved")}
          </span>
        )}
      </div>
      <Field label="Authenticator-Code" error={error("code")}>
        {(control) => (
          <input {...control} name="code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" inputMode="numeric" required />
        )}
      </Field>
      <p className="small muted">
        Nach dem Aktivieren wirst du auf allen Geräten abgemeldet. Verwende beim erneuten Anmelden mit Passwort den nächsten Code deiner App.
      </p>
      <div className="actions">
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          Abbrechen
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          Authenticator aktivieren
        </button>
      </div>
      <NoticeBanner notice={notice} />
    </form>
  );
}
